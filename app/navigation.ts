import { useSyncExternalStore } from "react";

/**
 * A deliberately tiny client-side router: the app has a handful of fixed pages for now.
 * Swap for a full router when pages gain parameters (recipe IDs in Stage C).
 */
export const NAVIGATE_EVENT = "fennl:navigate";

function subscribe(listener: () => void): () => void {
  window.addEventListener("popstate", listener);
  window.addEventListener(NAVIGATE_EVENT, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener(NAVIGATE_EVENT, listener);
  };
}

export function usePath(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.pathname,
    () => "/",
  );
}

/** The address's query string ("?q=lemon"), kept current like the path. */
export function useSearchString(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => "",
  );
}

const here = () => `${window.location.pathname}${window.location.search}`;

/**
 * Something on the page that mustn't be lost by leaving it (U7: a note being written). While
 * it's set, leaving the page asks first: `onLeave` is told where to, and goes there itself
 * (navigate with `force`) once the person has chosen. Closing or reloading the tab gets the
 * browser's own question.
 */
let guard: { path: string; onLeave: (to: string) => void } | null = null;

const warnBeforeUnload = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  // Older browsers ask only when this is set.
  event.returnValue = "";
};

/** Asks before leaving this page; returns the function that stops asking. */
export function guardLeaving(onLeave: (to: string) => void): () => void {
  const mine = { path: here(), onLeave };
  guard = mine;
  window.addEventListener("beforeunload", warnBeforeUnload);
  return () => {
    if (guard !== mine) return;
    guard = null;
    window.removeEventListener("beforeunload", warnBeforeUnload);
  };
}

// Back and forward: the address has changed already, so it's put back while the person chooses.
// Added before any page listens, so pages never see the address they didn't go to.
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (!guard || here() === guard.path) return;
    const to = here();
    window.history.pushState(null, "", guard.path);
    guard.onLeave(to);
  });
}

/**
 * Called just before `navigate` leaves the page for a new one (U34): a page keeps what it needs
 * to come back to (the recipe list's place) in its own history entry, which Back returns to.
 */
const beforeLeaving = new Set<() => void>();

/** Runs `keep` before each page change away from here; returns the function that stops it. */
export function onBeforeLeaving(keep: () => void): () => void {
  beforeLeaving.add(keep);
  return () => {
    beforeLeaving.delete(keep);
  };
}

/**
 * Switches page without reloading. `replace` swaps the current history entry (for redirects);
 * `force` leaves without asking (guardLeaving).
 */
export function navigate(to: string, options: { replace?: boolean; force?: boolean } = {}): void {
  if (to === here()) return;
  if (guard && !options.force && guard.path === here()) {
    guard.onLeave(to);
    return;
  }
  // Each entry remembers the page it was opened from (a redirect keeps its entry's), so a page
  // can go back to where the person was (`goBack`).
  const from = (window.history.state as { fennlFrom?: string } | null)?.fennlFrom;
  if (options.replace) window.history.replaceState(from ? { fennlFrom: from } : null, "", to);
  else {
    const page = here();
    for (const keep of beforeLeaving) keep();
    window.history.pushState({ fennlFrom: page }, "", to);
  }
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

/**
 * Back to the page this one was opened from in Fennl (as the browser's Back would), or, opened
 * some other way (a link, a new tab, a reload of an old address), to `fallback`.
 */
export function goBack(fallback: string): void {
  const from = (window.history.state as { fennlFrom?: string } | null)?.fennlFrom;
  if (from) window.history.back();
  else navigate(fallback, { replace: true });
}

/** One value from the address's query string, read when a page opens. */
export function queryParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

/**
 * Where to go after signing in: the page someone was sent to sign in from (?next=, set by the
 * app), only ever a path on this site, else the recipes.
 */
export function afterSignIn(): string {
  const next = queryParam("next");
  return next && /^\/(?![/\\])/.test(next) ? next : "/";
}
