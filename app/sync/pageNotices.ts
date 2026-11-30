import { useEffect, useId, useSyncExternalStore } from "react";

/**
 * Notices a page raises for a while (a choice that couldn't be saved), shown with the sync notices
 * at the bottom of the window (`SyncNotices`), so one appearing never pushes the page down (U29,
 * owner's rule 2026-11-30: pages don't jump).
 */
export interface PageNotice {
  key: string;
  text: string;
  /**
   * What to add to the notice that editing is paused, in place of this notice, while that one
   * shows: one notice rather than two over the page, which on a phone could cover the controls.
   */
  whilePaused?: string;
}

let entries: readonly { owner: string; notice: PageNotice }[] = [];
let notices: readonly PageNotice[] = [];
const listeners = new Set<() => void>();

function set(next: typeof entries) {
  entries = next;
  // Each key once, as first raised, however many components raise it.
  const seen = new Set<string>();
  notices = entries
    .map((entry) => entry.notice)
    .filter((notice) => !seen.has(notice.key) && Boolean(seen.add(notice.key)));
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Shows `notice` while the component is on the page and `notice` isn't null. */
export function usePageNotice(notice: PageNotice | null) {
  const owner = useId();
  const key = notice?.key;
  const text = notice?.text;
  const whilePaused = notice?.whilePaused;
  useEffect(() => {
    if (key === undefined || text === undefined) return;
    const raised: PageNotice =
      whilePaused === undefined ? { key, text } : { key, text, whilePaused };
    set([...entries, { owner, notice: raised }]);
    return () => set(entries.filter((entry) => entry.owner !== owner));
  }, [owner, key, text, whilePaused]);
}

/** The page's notices, oldest first. */
export function usePageNotices(): readonly PageNotice[] {
  return useSyncExternalStore(subscribe, () => notices);
}
