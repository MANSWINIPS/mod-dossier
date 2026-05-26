# Mod Dossier

**One-tap user history & moderation cockpit for Reddit moderators.**

Mod Dossier is a Devvit app for the [Reddit Mod Tools & Migration Hackathon 2026](https://mod-tools-migration.devpost.com/). It turns the multi-minute task of vetting a user into a 2-second glance, directly inside the post or comment a moderator is already looking at.

---

## How judges install Mod Dossier

Mod Dossier is published to the **Devvit App Directory** as `mod-dossier`. Once the app clears Reddit's review queue, any Reddit user can install it on a subreddit they moderate.

### Install via the developer portal

1. While logged into Reddit, open **https://developers.reddit.com/apps/mod-dossier**.
2. On the app page, use the **Install** action and pick a subreddit you moderate from the dropdown.
3. Confirm the install.

If you don't moderate a subreddit yet, create a private test sub in 10 seconds at https://www.reddit.com/subreddits/create, then install onto that.

### Install via the Devvit CLI

From any machine with Node.js 22+:

```bash
npx devvit login            # opens a browser, log in with your Reddit account
npx devvit install mod-dossier r/<your_subreddit>
```

> **Note for early judging windows:** if the app is still in Reddit's review queue when you click the link, the page may show "not allowed" or "under review." In that case the live demo install on **r/ModDossierTest_NI** lets you browse existing dossier posts immediately, and the install link will start working as soon as review clears (typically within hours).

### Then exercise it

1. Open your installed subreddit on Reddit (web or mobile app).
2. Open any post or comment → tap the `⋮` menu → tap **`Mod Dossier: dossier author`** (or **dossier commenter** / **open search**).
3. A dossier custom post opens with the user's account snapshot, in-sub stats, risk badges, recent removed content, shared mod notes, and inline ban/mute controls — all scoped to your subreddit.

---

## The problem

When a moderator sees a borderline rude comment, before deciding to remove / warn / ban they need context:

- Is this a brand-new throwaway account?
- Have they had lots of removed content **in this subreddit** before?
- Are they actually a long-time, trusted member having a bad day?
- Did another mod already leave a private note about them?

Today that means: tap username → scroll their global profile → mentally filter to this sub → open a separate ban form → lose the original context. Five-plus taps, dozens of times per day, per mod. Burnout-grade friction.

## What Mod Dossier does

One tap from a post or comment menu (mods-only) opens a **dossier post** showing, at a glance:

- **Account snapshot** – age, post karma, comment karma, verified email
- **In-subreddit activity** – posts, comments, posts removed, comments removed, removal rate %, approved count
- **Recent removed content samples** – titles/snippets, with timestamps
- **Risk badges** – `NEW ACCOUNT`, `LOW KARMA`, `MULTIPLE REMOVALS`, `HIGH REMOVAL RATE`, `VERIFIED EMAIL`, `TRUSTED MEMBER`
- **Shared private mod notes** – durable, team-wide institutional memory keyed by `(subreddit, user)`
- **Inline actions** – Ban (with reason + duration), Unban, Mute, Unmute

## Three entry points

| Where | Menu item | Behavior |
|---|---|---|
| Subreddit overflow menu | `Mod Dossier: open search` | Opens a dossier post with a username search box |
| Any post's `⋮` menu | `Mod Dossier: dossier author` | Opens a dossier for that post's author |
| Any comment's `⋮` menu | `Mod Dossier: dossier commenter` | Opens a dossier for that commenter |

All entry points are gated to `forUserType: moderator` so regular subscribers never see them.

## Auditable by design

Each investigation creates a **dedicated dossier post** in the subreddit. That's not a quirk of Devvit's webview model — it's a deliberate feature:

- **Auditable** – the mod team can see who investigated whom, and when.
- **Shareable** – mods can permalink a specific dossier in modmail or Discord (`reddit.com/r/<sub>/comments/<id>`) instead of describing context in prose.
- **Durable** – mod notes are keyed by `(subreddit, username)`, so they persist even if the original comment or post is deleted.

## How it gets used in production

`r/ModDossierTest_NI` is only the developer sandbox. The real deployment model is:

1. The app is published to the Devvit App Directory.
2. A moderator of any subreddit (e.g. r/AskReddit) installs Mod Dossier on their community.
3. From then on, the three menu items appear on **that subreddit's own posts and comments** — visible only to that subreddit's mods.
4. Mods investigate their own users, with stats scoped to their own subreddit's content.
5. Mod notes are private to that subreddit's mod team and persist across mod shifts.

Each install is fully isolated — its own notes, its own dossier posts, its own scoped data. The app doesn't centralize anything across communities.

## Why it matters for the hackathon

The Mod Tools track asks for tools that **reduce moderator workload and burnout** and **scale moderation to mobile**. Mod Dossier:

1. Collapses a 30-second, 5-tap investigation into a 2-second glance.
2. Preserves team knowledge across mods via shared notes – the next mod sees what the last mod noted.
3. Works on the Reddit mobile app, where most moderation actually happens now.
4. Surfaces only **subreddit-scoped** signals (removal rate here, not globally) – what actually matters to the decision at hand.

## Tech

- **Devvit Web 0.12.24** (HTTP server + webview pattern)
- **TypeScript** end-to-end (`src/shared/api.ts` is the typed contract)
- **Redis** for shared mod notes (`notes:{sub}:{user}`) and post-to-target mapping (`dossier:target:{postId}`)
- **Reddit Plugin** at `moderator` scope for user lookup, ban/mute, content history
- **esbuild** for client + server bundling

## Repository layout

```
mod-dossier/
├─ devvit.json             # app config: menus, server, triggers, permissions
├─ public/                 # webview assets (HTML/CSS, bundled client JS)
│  ├─ game.html
│  ├─ game.css
│  └─ game.js              # built from src/client/game.ts
├─ src/
│  ├─ shared/api.ts        # typed API contract
│  ├─ server/
│  │  ├─ index.ts          # createServer + listen
│  │  └─ server.ts         # all routes, redis, reddit, business logic
│  └─ client/game.ts       # dossier UI logic
└─ tools/build.ts          # esbuild config
```

## Permissions declared

```jsonc
"permissions": {
  "redis": true,
  "reddit": { "enable": true, "scope": "moderator" }
}
```

## Local development

```bash
npm install
npm run type-check   # tsc --noEmit
npm run build        # esbuild client + server
npm run dev <your_test_subreddit>   # devvit playtest
```

Then open `https://www.reddit.com/r/<your_test_subreddit>/?playtest=mod-dossier` and use the subreddit `⋮` menu → `Mod Dossier: open search`.

## License

BSD-3-Clause (see `LICENSE`).
