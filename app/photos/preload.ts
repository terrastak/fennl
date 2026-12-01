import { PRELOAD_BUDGET_BYTES, type PhotoCache } from "./cache";

// Covers fetched before they're opened (U34, owner's choices 2026-12-01), so a recipe's photo
// shows the moment its page opens. Quietly, two at a time, in the order the recipe list gives:
// the recipes on screen and just below first, then (on a computer) the rest, most likely first,
// until covers fetched ahead use PRELOAD_BUDGET_BYTES of this device. A pause on a recipe puts
// its cover first. Each photo is fetched once and kept (PhotoCache); nothing is fetched while the
// tab is hidden, offline, set to save data, or while `paused` says so (an import under way).

const AT_ONCE = 2;

/** Whether the browser was asked to save data (Chrome's "Lite mode", a phone's data saver). */
function savingData(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

export class CoverPreloader {
  private order: string[] = [];
  private first: string[] = [];
  private tried = new Set<string>();
  private running = 0;
  private stopped = false;

  constructor(
    private readonly cache: () => PhotoCache | null,
    private readonly paused: () => boolean,
  ) {}

  /** The covers to fetch, in order (the list's). Replaces the last plan. */
  plan(hashes: string[]): void {
    this.order = hashes;
    this.pump();
  }

  /** A cover wanted soon (a pause on its recipe): fetched next, budget or not. */
  soon(hash: string): void {
    this.first = [hash, ...this.first.filter((h) => h !== hash)].slice(0, 5);
    this.pump();
  }

  stop(): void {
    this.stopped = true;
  }

  private blocked(): boolean {
    return (
      this.stopped ||
      document.visibilityState !== "visible" ||
      !navigator.onLine ||
      savingData() ||
      this.paused()
    );
  }

  /** Starts fetches while there's room for one: hover first, then the plan within the budget. */
  pump(): void {
    const cache = this.cache();
    if (!cache || this.blocked()) return;
    while (this.running < AT_ONCE) {
      const { hashes, preloadedBytes } = cache.held();
      const wanted = (hash: string) => !hashes.has(hash) && !this.tried.has(hash);
      let next = this.first.find(wanted);
      if (next) this.first = this.first.filter((h) => h !== next);
      else if (preloadedBytes < PRELOAD_BUDGET_BYTES) next = this.order.find(wanted);
      if (!next) return;
      this.tried.add(next);
      this.running += 1;
      void cache
        .preload(next)
        .catch(() => 0)
        .finally(() => {
          this.running -= 1;
          this.pump();
        });
    }
  }
}
