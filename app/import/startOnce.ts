import { useEffect } from "react";

// An importer opened by the Import page with files already chosen (U55 part 1: dropped, chosen or
// pasted on the page) starts on them once, however often React runs its effects.

const started = new WeakSet<object>();

/** Runs `begin` once for `start` (the files the importer was opened with), when there are any. */
export function useStartOnce<T extends object>(start: T | undefined, begin: (start: T) => void) {
  useEffect(() => {
    if (!start || started.has(start)) return;
    started.add(start);
    begin(start);
    // Once per `start`, on purpose: `begin` changes with every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);
}
