import { context, requestExpandedMode } from "@devvit/web/client";
import { ApiEndpoint, type DossierResponse } from "../shared/api.ts";

const subtitle = document.getElementById("subtitle") as HTMLParagraphElement;
const openBtn = document.getElementById("open-btn") as HTMLButtonElement;
const hint = document.getElementById("hint") as HTMLParagraphElement;

openBtn.addEventListener("click", (e) => {
  requestExpandedMode(e, "dossier");
});

async function init(): Promise<void> {
  // Best effort: fetch initial info to populate the title.
  try {
    const r = await fetch(ApiEndpoint.Dossier);
    if (!r.ok) return;
    const data = (await r.json()) as DossierResponse;
    if (data.type !== "dossier") return;
    const d = data.data;
    if (d.mode === "user" && d.username) {
      subtitle.textContent = `Viewing u/${d.username} in r/${d.subredditName}`;
    } else if (d.mode === "search") {
      subtitle.textContent = `Search any user's history in r/${d.subredditName}`;
    }
    if (!d.viewerIsMod) {
      openBtn.disabled = true;
      openBtn.textContent = "Moderators only";
      hint.textContent =
        "This tool is restricted to moderators of this community.";
    }
  } catch {
    // Silent fallback — splash still works without server data.
  }
  if (!context.userId) {
    hint.textContent = "Sign in to use Mod Dossier.";
  }
}

init();

