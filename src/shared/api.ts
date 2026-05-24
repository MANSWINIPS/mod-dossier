// Shared API contract between the Mod Dossier client and server.

/** Risk signals computed for a user. */
export type RiskBadge =
  | "new_account"
  | "low_karma"
  | "multiple_removals"
  | "recently_banned"
  | "high_removal_rate"
  | "verified_email"
  | "trusted";

/** A single piece of removed content shown in the dossier. */
export type RemovedItem = {
  kind: "post" | "comment";
  id: string;
  title?: string;
  excerpt: string;
  createdAtIso: string;
  permalink: string;
  score: number;
  removedBy?: string;
  spam: boolean;
};

/** A moderator's private note about a user. */
export type ModNote = {
  id: string;
  modName: string;
  text: string;
  createdAtIso: string;
};

/** Snapshot of user activity in the current subreddit. */
export type SubStats = {
  postsTotal: number;
  postsRemoved: number;
  postsApproved: number;
  commentsTotal: number;
  commentsRemoved: number;
  commentsApproved: number;
  /** Removed / total, 0..1. */
  removalRate: number;
};

/** Mode the dossier post is in. */
export type DossierMode = "user" | "search";

/** Full dossier payload returned by /api/dossier. */
export type DossierData = {
  mode: DossierMode;
  /** Username being inspected. Empty when mode === "search" and nothing entered yet. */
  username: string;
  /** True if the user could not be found on Reddit. */
  notFound: boolean;
  /** Account-level info. */
  account?: {
    id: string;
    accountAgeDays: number;
    createdAtIso: string;
    linkKarma: number;
    commentKarma: number;
    hasVerifiedEmail: boolean;
    isAdmin: boolean;
    profileUrl: string;
  };
  /** Activity stats inside the current subreddit. */
  subStats?: SubStats;
  /** Recently removed content in this subreddit (up to 5). */
  recentRemoved?: RemovedItem[];
  /** Private mod notes for this user in this subreddit. */
  notes?: ModNote[];
  /** Computed risk badges. */
  badges?: RiskBadge[];
  /** Name of the subreddit being viewed. */
  subredditName: string;
  /** Whether the current viewer is a moderator (controls action buttons). */
  viewerIsMod: boolean;
};

export type DossierResponse = {
  type: "dossier";
  data: DossierData;
};

// ---------- Request bodies ----------

export type LookupRequest = {
  username: string;
};

export type AddNoteRequest = {
  username: string;
  text: string;
};

export type AddNoteResponse = {
  type: "addNote";
  note: ModNote;
};

export type ActionRequest = {
  action: "ban" | "unban" | "mute" | "unmute";
  username: string;
  reason?: string;
  /** Ban duration in days; 0 / undefined means permanent. */
  durationDays?: number;
  note?: string;
};

export type ActionResponse = {
  type: "action";
  ok: true;
  message: string;
};

// ---------- Endpoint constants ----------

export const ApiEndpoint = {
  /** Initial fetch from the webview to load a dossier. */
  Dossier: "/api/dossier",
  /** Look up a new user (used by the search mode). */
  Lookup: "/api/lookup",
  /** Add a moderator note. */
  AddNote: "/api/notes/add",
  /** Perform a moderator action (ban/mute/unban/unmute). */
  Action: "/api/action",
  /** Menu: create a search dossier post from the subreddit menu. */
  MenuSearch: "/internal/menu/dossier-search",
  /** Menu: create a dossier for the author of the selected post. */
  MenuFromPost: "/internal/menu/dossier-from-post",
  /** Menu: create a dossier for the author of the selected comment. */
  MenuFromComment: "/internal/menu/dossier-from-comment",
  /** App install trigger. */
  OnAppInstall: "/internal/on-app-install",
} as const;

export type ApiEndpoint = (typeof ApiEndpoint)[keyof typeof ApiEndpoint];

