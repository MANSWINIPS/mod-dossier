import { navigateTo } from "@devvit/web/client";
import {
  ApiEndpoint,
  type ActionRequest,
  type ActionResponse,
  type AddNoteRequest,
  type AddNoteResponse,
  type DossierData,
  type DossierResponse,
  type LookupRequest,
  type ModNote,
  type RemovedItem,
  type RiskBadge,
} from "../shared/api.ts";

// ---------------------------------------------------------------------------
// Element references
// ---------------------------------------------------------------------------
const $ = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

const page = $<HTMLDivElement>("page");
const subContext = $<HTMLDivElement>("sub-context");
const searchRow = $<HTMLElement>("search-row");
const searchInput = $<HTMLInputElement>("search-input");
const searchBtn = $<HTMLButtonElement>("search-btn");

const stateLoading = $<HTMLElement>("state-loading");
const stateEmpty = $<HTMLElement>("state-empty");
const stateNotFound = $<HTMLElement>("state-not-found");
const stateError = $<HTMLElement>("state-error");
const errorText = $<HTMLParagraphElement>("error-text");

const dossierEl = $<HTMLElement>("dossier");
const usernameEl = $<HTMLHeadingElement>("username");
const profileLink = $<HTMLAnchorElement>("profile-link");
const accountMeta = $<HTMLDivElement>("account-meta");
const badgesEl = $<HTMLDivElement>("badges");
const statsTitle = $<HTMLHeadingElement>("stats-title");
const statsGrid = $<HTMLDivElement>("stats-grid");
const removedList = $<HTMLUListElement>("removed-list");

const notesCard = $<HTMLElement>("notes-card");
const notesList = $<HTMLUListElement>("notes-list");
const noteInput = $<HTMLTextAreaElement>("note-input");
const noteAddBtn = $<HTMLButtonElement>("note-add-btn");

const actionsCard = $<HTMLElement>("actions-card");
const banDuration = $<HTMLInputElement>("ban-duration");
const banReason = $<HTMLInputElement>("ban-reason");
const btnBan = $<HTMLButtonElement>("btn-ban");
const btnUnban = $<HTMLButtonElement>("btn-unban");
const btnMute = $<HTMLButtonElement>("btn-mute");
const btnUnmute = $<HTMLButtonElement>("btn-unmute");
const actionStatus = $<HTMLDivElement>("action-status");
const toast = $<HTMLDivElement>("toast");

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let current: DossierData | null = null;

// ---------------------------------------------------------------------------
// Render helpers
// ---------------------------------------------------------------------------
function setState(
  which: "loading" | "empty" | "notFound" | "error" | "dossier",
  errMsg?: string,
): void {
  stateLoading.hidden = which !== "loading";
  stateEmpty.hidden = which !== "empty";
  stateNotFound.hidden = which !== "notFound";
  stateError.hidden = which !== "error";
  dossierEl.hidden = which !== "dossier";
  if (which === "error" && errMsg) errorText.textContent = errMsg;
}

function showToast(text: string, kind: "success" | "error" | "" = ""): void {
  toast.textContent = text;
  toast.className = "toast" + (kind ? ` ${kind}` : "");
  toast.hidden = false;
  window.setTimeout(() => {
    toast.hidden = true;
  }, 3500);
}

const BADGE_META: Record<
  RiskBadge,
  { label: string; cls: "risk" | "warn" | "good" | "" }
> = {
  new_account: { label: "New account", cls: "warn" },
  low_karma: { label: "Low karma", cls: "warn" },
  multiple_removals: { label: "Multiple removals", cls: "risk" },
  recently_banned: { label: "Recently banned", cls: "risk" },
  high_removal_rate: { label: "High removal rate", cls: "risk" },
  verified_email: { label: "Verified email", cls: "" },
  trusted: { label: "Trusted contributor", cls: "good" },
};

function renderBadges(badges: RiskBadge[] = []): void {
  badgesEl.innerHTML = "";
  if (badges.length === 0) {
    const span = document.createElement("span");
    span.className = "badge";
    span.textContent = "No flags";
    badgesEl.appendChild(span);
    return;
  }
  for (const b of badges) {
    const meta = BADGE_META[b];
    const span = document.createElement("span");
    span.className = "badge" + (meta.cls ? ` ${meta.cls}` : "");
    span.textContent = meta.label;
    badgesEl.appendChild(span);
  }
}

function renderAccountMeta(d: DossierData): void {
  accountMeta.innerHTML = "";
  if (!d.account) return;
  const rows: Array<[string, string]> = [
    ["Account age", `${d.account.accountAgeDays} day(s)`],
    ["Post karma", String(d.account.linkKarma)],
    ["Comment karma", String(d.account.commentKarma)],
    [
      "Email",
      d.account.hasVerifiedEmail ? "Verified" : "Not verified",
    ],
  ];
  if (d.account.isAdmin) rows.push(["Reddit role", "Admin"]);
  for (const [k, v] of rows) {
    const span = document.createElement("span");
    span.innerHTML = `<strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}`;
    accountMeta.appendChild(span);
  }
}

function renderStats(d: DossierData): void {
  statsTitle.textContent = `Activity in r/${d.subredditName}`;
  statsGrid.innerHTML = "";
  if (!d.subStats) return;
  const s = d.subStats;
  const cells: Array<{ label: string; value: string; cls?: "bad" | "good" }> = [
    { label: "Posts", value: String(s.postsTotal) },
    { label: "Posts removed", value: String(s.postsRemoved), cls: s.postsRemoved > 0 ? "bad" : undefined },
    { label: "Comments", value: String(s.commentsTotal) },
    { label: "Comments removed", value: String(s.commentsRemoved), cls: s.commentsRemoved > 0 ? "bad" : undefined },
    {
      label: "Removal rate",
      value: `${Math.round(s.removalRate * 100)}%`,
      cls: s.removalRate >= 0.3 ? "bad" : s.removalRate === 0 ? "good" : undefined,
    },
    { label: "Approved (total)", value: String(s.postsApproved + s.commentsApproved) },
  ];
  for (const c of cells) {
    const wrap = document.createElement("div");
    wrap.className = "stat";
    const lab = document.createElement("div");
    lab.className = "stat-label";
    lab.textContent = c.label;
    const val = document.createElement("div");
    val.className = "stat-value" + (c.cls ? ` ${c.cls}` : "");
    val.textContent = c.value;
    wrap.appendChild(lab);
    wrap.appendChild(val);
    statsGrid.appendChild(wrap);
  }
}

function renderRemoved(items: RemovedItem[] = []): void {
  removedList.innerHTML = "";
  if (items.length === 0) {
    const li = document.createElement("li");
    li.className = "empty-row";
    li.textContent = "No removed content in this community (recent sample).";
    removedList.appendChild(li);
    return;
  }
  for (const it of items) {
    const li = document.createElement("li");
    li.className = "removed-item";
    const meta = document.createElement("div");
    meta.className = "removed-meta";
    const created = new Date(it.createdAtIso);
    meta.textContent = `${it.kind.toUpperCase()} • ${created.toLocaleDateString()} • score ${it.score}${
      it.spam ? " • SPAM" : ""
    }`;
    li.appendChild(meta);
    if (it.title) {
      const t = document.createElement("div");
      t.className = "removed-title";
      t.textContent = it.title;
      li.appendChild(t);
    }
    if (it.excerpt) {
      const e = document.createElement("div");
      e.className = "removed-excerpt";
      e.textContent = it.excerpt;
      li.appendChild(e);
    }
    if (it.permalink) {
      const a = document.createElement("a");
      a.className = "removed-link";
      a.href = it.permalink.startsWith("http")
        ? it.permalink
        : `https://www.reddit.com${it.permalink}`;
      a.textContent = "View on Reddit ↗";
      a.target = "_blank";
      a.rel = "noopener";
      a.addEventListener("click", (ev) => {
        ev.preventDefault();
        navigateTo(a.href);
      });
      li.appendChild(a);
    }
    removedList.appendChild(li);
  }
}

function renderNotes(notes: ModNote[] = []): void {
  notesList.innerHTML = "";
  if (notes.length === 0) {
    const li = document.createElement("li");
    li.className = "empty-row";
    li.textContent = "No mod notes yet.";
    notesList.appendChild(li);
    return;
  }
  for (const n of notes) {
    const li = document.createElement("li");
    li.className = "note-item";
    const meta = document.createElement("div");
    meta.className = "note-meta";
    const when = new Date(n.createdAtIso);
    meta.textContent = `u/${n.modName} • ${when.toLocaleString()}`;
    const txt = document.createElement("div");
    txt.className = "note-text";
    txt.textContent = n.text;
    li.appendChild(meta);
    li.appendChild(txt);
    notesList.appendChild(li);
  }
}

function renderDossier(d: DossierData): void {
  current = d;
  subContext.textContent = `r/${d.subredditName}`;

  // Search row visibility
  searchRow.hidden = d.mode !== "search";

  if (d.mode === "search" && !d.username) {
    setState("empty");
    return;
  }
  if (d.notFound) {
    setState("notFound");
    return;
  }
  if (!d.account) {
    setState("notFound");
    return;
  }

  usernameEl.textContent = `u/${d.username}`;
  profileLink.href = d.account.profileUrl ?? `https://www.reddit.com/user/${d.username}`;
  profileLink.addEventListener("click", linkInterceptor);
  renderAccountMeta(d);
  renderBadges(d.badges);
  renderStats(d);
  renderRemoved(d.recentRemoved);
  renderNotes(d.notes);

  // Mod-only sections
  const isMod = d.viewerIsMod;
  notesCard.hidden = !isMod;
  actionsCard.hidden = !isMod;

  setState("dossier");
}

function linkInterceptor(ev: Event): void {
  ev.preventDefault();
  const a = ev.currentTarget as HTMLAnchorElement;
  navigateTo(a.href);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ---------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------
async function loadInitial(): Promise<void> {
  setState("loading");
  try {
    const r = await fetch(ApiEndpoint.Dossier);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = (await r.json()) as DossierResponse;
    if (data.type !== "dossier") throw new Error("Bad response");
    renderDossier(data.data);
  } catch (e) {
    console.error("loadInitial failed", e);
    setState("error", e instanceof Error ? e.message : String(e));
  }
}

async function doLookup(username: string): Promise<void> {
  setState("loading");
  try {
    const r = await fetch(ApiEndpoint.Lookup, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username } satisfies LookupRequest),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = (await r.json()) as DossierResponse;
    if (data.type !== "dossier") throw new Error("Bad response");
    renderDossier(data.data);
  } catch (e) {
    setState("error", e instanceof Error ? e.message : String(e));
  }
}

async function doAddNote(): Promise<void> {
  if (!current || !current.username) return;
  const text = noteInput.value.trim();
  if (!text) {
    showToast("Note text required.", "error");
    return;
  }
  noteAddBtn.disabled = true;
  try {
    const r = await fetch(ApiEndpoint.AddNote, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: current.username,
        text,
      } satisfies AddNoteRequest),
    });
    const data = (await r.json()) as AddNoteResponse | { error: string };
    if (!r.ok || !("type" in data)) {
      throw new Error("error" in data ? data.error : `HTTP ${r.status}`);
    }
    current.notes = [data.note, ...(current.notes ?? [])];
    renderNotes(current.notes);
    noteInput.value = "";
    showToast("Note added.", "success");
  } catch (e) {
    showToast(e instanceof Error ? e.message : String(e), "error");
  } finally {
    noteAddBtn.disabled = false;
  }
}

async function doAction(
  action: ActionRequest["action"],
  confirmMsg?: string,
): Promise<void> {
  if (!current || !current.username) return;
  if (confirmMsg && !window.confirm(confirmMsg)) return;

  actionStatus.textContent = "Working…";
  const body: ActionRequest = {
    action,
    username: current.username,
  };
  if (action === "ban") {
    const days = Number(banDuration.value);
    if (Number.isFinite(days) && days > 0) body.durationDays = days;
    if (banReason.value.trim()) body.reason = banReason.value.trim();
  }
  try {
    const r = await fetch(ApiEndpoint.Action, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await r.json()) as ActionResponse | { error: string };
    if (!r.ok || !("type" in data)) {
      throw new Error("error" in data ? data.error : `HTTP ${r.status}`);
    }
    actionStatus.textContent = data.message;
    showToast(data.message, "success");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    actionStatus.textContent = msg;
    showToast(msg, "error");
  }
}

// ---------------------------------------------------------------------------
// Wire up events
// ---------------------------------------------------------------------------
searchBtn.addEventListener("click", () => {
  const u = searchInput.value.trim();
  if (u) doLookup(u);
});
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const u = searchInput.value.trim();
    if (u) doLookup(u);
  }
});

noteAddBtn.addEventListener("click", doAddNote);

btnBan.addEventListener("click", () => {
  const days = banDuration.value
    ? `${banDuration.value} day(s)`
    : "permanently";
  doAction("ban", `Ban u/${current?.username ?? ""} ${days}?`);
});
btnUnban.addEventListener("click", () => {
  doAction("unban", `Unban u/${current?.username ?? ""}?`);
});
btnMute.addEventListener("click", () => {
  doAction("mute", `Mute u/${current?.username ?? ""} (72h)?`);
});
btnUnmute.addEventListener("click", () => {
  doAction("unmute", `Unmute u/${current?.username ?? ""}?`);
});

// kick off
loadInitial();

// Silence unused 'page' warning — keeps reference for future use.
void page;

