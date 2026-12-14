import type { OverviewResponse } from "../../shared/recipeList";
import { RECIPE_SCHEMA_VERSION } from "../../shared/recipe";

// The quick list of every recipe (2026-12-14), asked for the moment the app starts on a browser
// that has never downloaded anyone's recipes (a new device, or one the browser cleared): before
// the sign-in check has even answered, so it arrives as soon as it can. Whose it is comes with it
// (the caller is the first member); the sync engine takes it only if it's the signed-in
// person's, and asks again otherwise.

/** Some account's recipes were downloaded in this browser (set as a first download ends). */
const DOWNLOADED_KEY = "fennl:downloaded";

let early: Promise<OverviewResponse | null> | null = null;

function downloadedHere(): boolean {
  try {
    return localStorage.getItem(DOWNLOADED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Notes that a first download finished in this browser. */
export function noteDownloadedHere() {
  try {
    localStorage.setItem(DOWNLOADED_KEY, "1");
  } catch {
    // Not kept: the quick list is asked for at the next start too, and set aside.
  }
}

/** Starts asking, when this browser has nothing downloaded. Called once, as the app starts. */
export function fetchOverviewEarly() {
  if (early || downloadedHere()) return;
  early = fetch(`/api/sync/overview?schemaVersion=${RECIPE_SCHEMA_VERSION}`, {
    credentials: "same-origin",
  })
    .then((res) => (res.ok ? (res.json() as Promise<OverviewResponse>) : null))
    .catch(() => null);
}

/** The early answer, if it's this person's (once only). */
export function takeEarlyOverview(userId: string): Promise<OverviewResponse | null> | null {
  const asked = early;
  early = null;
  return asked?.then((found) => (found?.members[0]?.userId === userId ? found : null)) ?? null;
}
