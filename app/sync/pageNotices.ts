import { useEffect, useSyncExternalStore } from "react";

/**
 * Notices a page raises for a while (a choice that couldn't be saved), shown with the sync notices
 * at the bottom of the window (`SyncNotices`), so one appearing never pushes the page down (U29,
 * owner's rule 2026-11-30: pages don't jump).
 */
export type PageNotice = { key: string; text: string };

let notices: readonly PageNotice[] = [];
const listeners = new Set<() => void>();

function set(next: readonly PageNotice[]) {
  notices = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Shows `text` under `key` while the component is on the page and `text` isn't null. */
export function usePageNotice(key: string, text: string | null) {
  useEffect(() => {
    if (text === null) return;
    set([...notices.filter((notice) => notice.key !== key), { key, text }]);
    return () => set(notices.filter((notice) => notice.key !== key));
  }, [key, text]);
}

/** The page's notices, oldest first. */
export function usePageNotices(): readonly PageNotice[] {
  return useSyncExternalStore(subscribe, () => notices);
}
