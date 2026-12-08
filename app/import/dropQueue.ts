import { useSyncExternalStore } from "react";

// Dropping anywhere in Fennl (U55 part 1, owner's choice 2026-12-08): what's dropped (or pasted) on
// any page waits here for the Import page, which opens and turns each into a row under "Just now".
// A page that wants dropped photos for itself (the recipe editor, owner's choice 2026-12-08: photos
// dropped anywhere in it go on that recipe) claims them while it's open.

/** Something brought to Fennl to import. */
export type Incoming =
  { kind: "files"; files: File[] } | { kind: "text"; text: string } | { kind: "link"; url: string };

let queued: Incoming[] = [];
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

/** Hands something to the Import page. */
export function queueImport(item: Incoming): void {
  queued = [...queued, item];
  notify();
}

/** What's waiting, taken: each item is handed out once. */
export function takeQueued(): Incoming[] {
  const taken = queued;
  if (taken.length === 0) return taken;
  queued = [];
  notify();
  return taken;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** How many things are waiting for the Import page, kept current. */
export function useQueuedCount(): number {
  return useSyncExternalStore(
    subscribe,
    () => queued.length,
    () => 0,
  );
}

/** A page that takes dropped photos for itself; answers whether it took them. */
export type PhotoClaim = (files: File[]) => boolean;

let photoClaim: PhotoClaim | null = null;

/** Claims dropped photos while the page is open; returns the function that lets them go. */
export function claimDroppedPhotos(claim: PhotoClaim): () => void {
  photoClaim = claim;
  return () => {
    if (photoClaim === claim) photoClaim = null;
  };
}

/** The page taking dropped photos, if any. */
export function droppedPhotoClaim(): PhotoClaim | null {
  return photoClaim;
}
