import type { IncomingMessage, ServerResponse } from "node:http";
import { once } from "node:events";
import { context, reddit, redis } from "@devvit/web/server";
import type {
  PartialJsonValue,
  TriggerResponse,
  UiResponse,
} from "@devvit/web/shared";
import {
  ApiEndpoint,
  type ActionRequest,
  type ActionResponse,
  type AddNoteRequest,
  type AddNoteResponse,
  type DossierData,
  type DossierMode,
  type DossierResponse,
  type LookupRequest,
  type ModNote,
  type RemovedItem,
  type RiskBadge,
  type SubStats,
} from "../shared/api.ts";

// ============================================================================
// Server bootstrap
// ============================================================================

export async function serverOnRequest(
  req: IncomingMessage,
  rsp: ServerResponse,
): Promise<void> {
  try {
    await onRequest(req, rsp);
  } catch (err) {
    const msg = `server error; ${err instanceof Error ? err.stack : err}`;
    console.error(msg);
    writeJSON<ErrorResponse>(500, { error: msg, status: 500 }, rsp);
  }
}

async function onRequest(
  req: IncomingMessage,
  rsp: ServerResponse,
): Promise<void> {
  const url = req.url;
  if (!url || url === "/") {
    writeJSON<ErrorResponse>(404, { error: "not found", status: 404 }, rsp);
    return;
  }

  // Strip query string for routing.
  const path = url.split("?", 1)[0] as ApiEndpoint;
  let body: PartialJsonValue;

  switch (path) {
    case ApiEndpoint.Dossier:
      body = await onDossier();
      break;
    case ApiEndpoint.Lookup:
      body = await onLookup(req);
      break;
    case ApiEndpoint.AddNote:
      body = await onAddNote(req);
      break;
    case ApiEndpoint.Action:
      body = await onAction(req);
      break;
    case ApiEndpoint.MenuSearch:
      body = await onMenuSearch();
      break;
    case ApiEndpoint.MenuFromPost:
      body = await onMenuFromPost();
      break;
    case ApiEndpoint.MenuFromComment:
      body = await onMenuFromComment();
      break;
    case ApiEndpoint.OnAppInstall:
      body = await onAppInstall();
      break;
    default:
      body = { error: `unknown endpoint: ${path}`, status: 404 };
      break;
  }

  const status =
    typeof body === "object" && body !== null && "status" in body
      ? Number(body.status)
      : 200;
  writeJSON<PartialJsonValue>(status, body, rsp);
}

// ============================================================================
// Redis key helpers
// ============================================================================

function targetKey(postId: string): string {
  return `dossier:target:${postId}`;
}

function modeKey(postId: string): string {
  return `dossier:mode:${postId}`;
}

function notesKey(subreddit: string, username: string): string {
  return `notes:${subreddit.toLowerCase()}:${username.toLowerCase()}`;
}

// ============================================================================
// Menu handlers — create a dossier post and navigate to it
// ============================================================================

async function onMenuSearch(): Promise<UiResponse> {
  const sub = requireSubreddit();
  const post = await reddit.submitCustomPost({
    subredditName: sub,
    title: `Mod Dossier — Search (r/${sub})`,
    entry: "default",
  });
  await redis.set(modeKey(post.id), "search");
  return {
    showToast: { text: "Mod Dossier search post created.", appearance: "success" },
    navigateTo: post.url,
  };
}

async function onMenuFromPost(): Promise<UiResponse> {
  const sub = requireSubreddit();
  if (!context.postId) {
    return errToast("This menu must be used from a post.");
  }
  let authorName: string | undefined;
  try {
    const targetPost = await reddit.getPostById(context.postId);
    authorName = targetPost.authorName;
  } catch (e) {
    console.error("getPostById failed", e);
  }
  if (!authorName || authorName === "[deleted]") {
    return errToast("Could not determine the post's author.");
  }
  return await createUserDossierPost(sub, authorName);
}

async function onMenuFromComment(): Promise<UiResponse> {
  const sub = requireSubreddit();
  if (!context.commentId) {
    return errToast("This menu must be used from a comment.");
  }
  let authorName: string | undefined;
  try {
    const targetComment = await reddit.getCommentById(context.commentId);
    authorName = targetComment.authorName;
  } catch (e) {
    console.error("getCommentById failed", e);
  }
  if (!authorName || authorName === "[deleted]") {
    return errToast("Could not determine the comment's author.");
  }
  return await createUserDossierPost(sub, authorName);
}

async function createUserDossierPost(
  subredditName: string,
  username: string,
): Promise<UiResponse> {
  const post = await reddit.submitCustomPost({
    subredditName,
    title: `Mod Dossier — u/${username}`,
    entry: "default",
    textFallback: {
      text: `Mod Dossier for u/${username} in r/${subredditName}. Open in the Reddit app to view.`,
    },
  });
  await redis.set(modeKey(post.id), "user");
  await redis.set(targetKey(post.id), username);
  return {
    showToast: { text: `Dossier opened for u/${username}.`, appearance: "success" },
    navigateTo: post.url,
  };
}

function errToast(text: string): UiResponse {
  return { showToast: { text, appearance: "neutral" } };
}

// ============================================================================
// Dossier load — called from the webview on mount
// ============================================================================

async function onDossier(): Promise<DossierResponse> {
  const sub = requireSubreddit();
  const postId = context.postId;
  let mode: DossierMode = "search";
  let username = "";

  if (postId) {
    const storedMode = await redis.get(modeKey(postId));
    if (storedMode === "user" || storedMode === "search") {
      mode = storedMode;
    }
    if (mode === "user") {
      username = (await redis.get(targetKey(postId))) ?? "";
    }
  }

  const viewerIsMod = await currentViewerIsMod(sub);

  if (mode === "search" || !username) {
    return {
      type: "dossier",
      data: {
        mode,
        username: "",
        notFound: false,
        subredditName: sub,
        viewerIsMod,
      },
    };
  }

  const data = await buildDossier(sub, username, viewerIsMod);
  return { type: "dossier", data };
}

async function onLookup(req: IncomingMessage): Promise<DossierResponse> {
  const sub = requireSubreddit();
  const { username } = await readJSON<LookupRequest>(req).catch(() => ({
    username: "",
  }));
  const cleaned = (username ?? "").trim().replace(/^u\//i, "");
  const viewerIsMod = await currentViewerIsMod(sub);

  if (!cleaned) {
    return {
      type: "dossier",
      data: {
        mode: "search",
        username: "",
        notFound: false,
        subredditName: sub,
        viewerIsMod,
      },
    };
  }

  const data = await buildDossier(sub, cleaned, viewerIsMod);
  // Preserve search mode even after lookup so the search box stays available.
  data.mode = "search";
  return { type: "dossier", data };
}

async function buildDossier(
  subredditName: string,
  username: string,
  viewerIsMod: boolean,
): Promise<DossierData> {
  const user = await safe(() => reddit.getUserByUsername(username));
  if (!user) {
    return {
      mode: "user",
      username,
      notFound: true,
      subredditName,
      viewerIsMod,
    };
  }

  const [posts, comments, notes] = await Promise.all([
    safe(() =>
      reddit
        .getPostsByUser({ username, sort: "new", limit: 50 })
        .get(50),
    ).then((r) => r ?? []),
    safe(() =>
      reddit
        .getCommentsByUser({ username, sort: "new", limit: 50 })
        .get(50),
    ).then((r) => r ?? []),
    loadNotes(subredditName, username),
  ]);

  // Filter to current sub only.
  const subPosts = posts.filter(
    (p) => p.subredditName?.toLowerCase() === subredditName.toLowerCase(),
  );
  const subComments = comments.filter(
    (c) => c.subredditName?.toLowerCase() === subredditName.toLowerCase(),
  );

  const postsRemoved = subPosts.filter((p) => p.removed || p.spam).length;
  const postsApproved = subPosts.filter((p) => p.approved).length;
  const commentsRemoved = subComments.filter((c) => c.removed || c.spam).length;
  const commentsApproved = subComments.filter((c) => c.approved).length;
  const total = subPosts.length + subComments.length;
  const removed = postsRemoved + commentsRemoved;
  const removalRate = total > 0 ? removed / total : 0;

  const subStats: SubStats = {
    postsTotal: subPosts.length,
    postsRemoved,
    postsApproved,
    commentsTotal: subComments.length,
    commentsRemoved,
    commentsApproved,
    removalRate,
  };

  const recentRemoved: RemovedItem[] = [
    ...subPosts
      .filter((p) => p.removed || p.spam)
      .slice(0, 5)
      .map<RemovedItem>((p) => ({
        kind: "post",
        id: p.id,
        title: p.title,
        excerpt: (p.body ?? "").slice(0, 240),
        createdAtIso: safeIso(p.createdAt),
        permalink: p.permalink,
        score: p.score,
        removedBy: p.removedBy,
        spam: p.spam,
      })),
    ...subComments
      .filter((c) => c.removed || c.spam)
      .slice(0, 5)
      .map<RemovedItem>((c) => ({
        kind: "comment",
        id: c.id,
        excerpt: (c.body ?? "").slice(0, 240),
        createdAtIso: safeIso(c.createdAt),
        permalink: c.permalink,
        score: c.score,
        spam: c.spam,
      })),
  ]
    .sort((a, b) => (a.createdAtIso < b.createdAtIso ? 1 : -1))
    .slice(0, 5);

  const ageDays = ageInDays(user.createdAt);
  const badges = computeBadges({
    ageDays,
    linkKarma: user.linkKarma,
    commentKarma: user.commentKarma,
    hasVerifiedEmail: user.hasVerifiedEmail,
    removalRate,
    removedCount: removed,
    activityCount: total,
  });

  return {
    mode: "user",
    username: user.username,
    notFound: false,
    account: {
      id: user.id,
      accountAgeDays: ageDays,
      createdAtIso: safeIso(user.createdAt),
      linkKarma: user.linkKarma,
      commentKarma: user.commentKarma,
      hasVerifiedEmail: user.hasVerifiedEmail,
      isAdmin: user.isAdmin,
      profileUrl: user.url,
    },
    subStats,
    recentRemoved,
    notes,
    badges,
    subredditName,
    viewerIsMod,
  };
}

// ============================================================================
// Notes
// ============================================================================

async function loadNotes(
  subredditName: string,
  username: string,
): Promise<ModNote[]> {
  const raw = await redis.get(notesKey(subredditName, username));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as ModNote[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveNotes(
  subredditName: string,
  username: string,
  notes: ModNote[],
): Promise<void> {
  await redis.set(notesKey(subredditName, username), JSON.stringify(notes));
}

async function onAddNote(req: IncomingMessage): Promise<AddNoteResponse | ErrorResponse> {
  const sub = requireSubreddit();
  if (!(await currentViewerIsMod(sub))) {
    return { error: "Only moderators can add notes.", status: 403 };
  }
  const { username, text } = await readJSON<AddNoteRequest>(req).catch(() => ({
    username: "",
    text: "",
  }));
  const cleanedName = (username ?? "").trim().replace(/^u\//i, "");
  const cleanedText = (text ?? "").trim().slice(0, 500);
  if (!cleanedName || !cleanedText) {
    return { error: "Username and note text are required.", status: 400 };
  }
  const notes = await loadNotes(sub, cleanedName);
  const note: ModNote = {
    id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    modName: context.username ?? "unknown",
    text: cleanedText,
    createdAtIso: new Date().toISOString(),
  };
  notes.unshift(note);
  // Keep last 50 notes per user/sub.
  await saveNotes(sub, cleanedName, notes.slice(0, 50));
  return { type: "addNote", note };
}

// ============================================================================
// Moderator actions
// ============================================================================

async function onAction(
  req: IncomingMessage,
): Promise<ActionResponse | ErrorResponse> {
  const sub = requireSubreddit();
  if (!(await currentViewerIsMod(sub))) {
    return { error: "Only moderators can perform actions.", status: 403 };
  }
  const body = await readJSON<ActionRequest>(req).catch(() => null);
  if (!body || !body.action || !body.username) {
    return { error: "Invalid action request.", status: 400 };
  }
  const username = body.username.trim().replace(/^u\//i, "");
  const reason = (body.reason ?? "Mod Dossier action").slice(0, 100);
  const note = (body.note ?? `via Mod Dossier by u/${context.username ?? "?"}`).slice(0, 250);

  try {
    switch (body.action) {
      case "ban":
        await reddit.banUser({
          subredditName: sub,
          username,
          reason,
          note,
          duration:
            body.durationDays && body.durationDays > 0
              ? body.durationDays
              : undefined,
        });
        return {
          type: "action",
          ok: true,
          message: `u/${username} banned from r/${sub}${
            body.durationDays ? ` for ${body.durationDays} day(s)` : " permanently"
          }.`,
        };
      case "unban":
        await reddit.unbanUser(username, sub);
        return {
          type: "action",
          ok: true,
          message: `u/${username} unbanned from r/${sub}.`,
        };
      case "mute":
        await reddit.muteUser({ subredditName: sub, username, note });
        return {
          type: "action",
          ok: true,
          message: `u/${username} muted in r/${sub}.`,
        };
      case "unmute":
        await reddit.unmuteUser(username, sub);
        return {
          type: "action",
          ok: true,
          message: `u/${username} unmuted in r/${sub}.`,
        };
      default:
        return { error: `Unknown action: ${String(body.action)}`, status: 400 };
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { error: `Action failed: ${msg}`, status: 500 };
  }
}

// ============================================================================
// App install
// ============================================================================

async function onAppInstall(): Promise<TriggerResponse> {
  // No initial post needed; mods invoke menu actions on demand.
  return {};
}

// ============================================================================
// Helpers
// ============================================================================

function requireSubreddit(): string {
  if (!context.subredditName) throw new Error("no subreddit in context");
  return context.subredditName;
}

async function currentViewerIsMod(subredditName: string): Promise<boolean> {
  try {
    const user = await reddit.getCurrentUser();
    if (!user) return false;
    const perms = await user.getModPermissionsForSubreddit(subredditName);
    return Array.isArray(perms) && perms.length > 0;
  } catch {
    return false;
  }
}

function ageInDays(d: Date): number {
  const ms = Date.now() - d.getTime();
  return Math.max(0, Math.floor(ms / (1000 * 60 * 60 * 24)));
}

function safeIso(d: Date): string {
  try {
    return d.toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}

function computeBadges(args: {
  ageDays: number;
  linkKarma: number;
  commentKarma: number;
  hasVerifiedEmail: boolean;
  removalRate: number;
  removedCount: number;
  activityCount: number;
}): RiskBadge[] {
  const badges: RiskBadge[] = [];
  if (args.ageDays < 14) badges.push("new_account");
  if (args.linkKarma + args.commentKarma < 50) badges.push("low_karma");
  if (args.removedCount >= 3) badges.push("multiple_removals");
  if (args.activityCount >= 5 && args.removalRate >= 0.5)
    badges.push("high_removal_rate");
  if (args.hasVerifiedEmail) badges.push("verified_email");
  if (
    args.ageDays >= 365 &&
    args.linkKarma + args.commentKarma >= 1000 &&
    args.removalRate <= 0.05
  ) {
    badges.push("trusted");
  }
  return badges;
}

async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    console.error("safe() caught:", e);
    return undefined;
  }
}

// ============================================================================
// HTTP utilities
// ============================================================================

type ErrorResponse = {
  error: string;
  status: number;
};

function writeJSON<T extends PartialJsonValue>(
  status: number,
  json: Readonly<T>,
  rsp: ServerResponse,
): void {
  const body = JSON.stringify(json);
  const len = Buffer.byteLength(body);
  rsp.writeHead(status, {
    "Content-Length": len,
    "Content-Type": "application/json",
  });
  rsp.end(body);
}

async function readJSON<T>(req: IncomingMessage): Promise<T> {
  const chunks: Uint8Array[] = [];
  req.on("data", (chunk) => chunks.push(chunk));
  await once(req, "end");
  return JSON.parse(`${Buffer.concat(chunks)}`);
}

