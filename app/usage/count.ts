import type { Feature } from "../../shared/usage";

// Features used (H4, Records › Usage): counted here and sent once a minute, and when the page is
// left, as plain counts: nothing about who (the server knows only that someone signed in sent
// them) or which recipe.

const counts = new Map<Feature, number>();
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

function send(keepalive: boolean) {
  timer = null;
  if (counts.size === 0) return;
  const body = JSON.stringify({ counts: Object.fromEntries(counts) });
  counts.clear();
  void fetch("/api/usage/features", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keepalive,
  }).catch(() => undefined);
}

/** One use of a feature. Never throws. */
export function countFeature(feature: Feature): void {
  if (typeof window === "undefined") return;
  counts.set(feature, Math.min((counts.get(feature) ?? 0) + 1, 200));
  if (!listening) {
    listening = true;
    window.addEventListener("pagehide", () => send(true));
  }
  timer ??= setTimeout(() => send(false), 60_000);
}
