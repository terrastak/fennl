import { useCallback, useEffect, useRef, type RefObject } from "react";
import { paprikaRunning } from "../import/paprikaRun";
import { CoverPreloader } from "../photos/preload";
import { currentPhotoCache } from "../photos/usePhoto";
import type { RecipeSummary } from "../sync/dbProtocol";

// The recipe list's covers fetched before they're opened (U34, owner's choices 2026-12-01): the
// recipes on screen and just below first; on a computer then the rest, most likely first
// (favorites, then the most recently made, then the list's order), within the budget; on a phone
// or tablet, which may be on mobile data, only those on screen and just below.

/** Each cover once, in order. */
function covers(recipes: RecipeSummary[]): string[] {
  return recipes.flatMap((recipe) => (recipe.cover ? [recipe.cover.hash] : []));
}

/** The order covers are fetched in. `near` holds the recipes on screen or just below. */
export function preloadOrder(
  cards: RecipeSummary[],
  near: ReadonlySet<string>,
  wholeList: boolean,
): string[] {
  const nearFirst = covers(cards.filter((recipe) => near.has(recipe.id)));
  if (!wholeList) return [...new Set(nearFirst)];
  const favorites = covers(cards.filter((recipe) => recipe.favorite));
  const made = covers(
    cards
      .filter((recipe) => recipe.lastMadeOn !== null)
      .sort((a, b) => (b.lastMadeOn ?? "").localeCompare(a.lastMadeOn ?? "")),
  );
  return [...new Set([...nearFirst, ...favorites, ...made, ...covers(cards)])];
}

/**
 * Fetches the list's covers ahead (see above). `listRef` holds the cards (each `<li>` with its
 * `data-recipe-id`); `shown` is how many are drawn, so newly drawn ones are watched too. Returns
 * what to call when the pointer rests on a recipe, to fetch its cover next.
 */
export function useCoverPreload(
  listRef: RefObject<HTMLElement | null>,
  cards: RecipeSummary[],
  shown: number,
  wholeList: boolean,
): (hash: string) => void {
  const preloader = useRef<CoverPreloader | null>(null);
  const near = useRef(new Set<string>());
  const latest = useRef({ cards, wholeList });

  const replan = useCallback(() => {
    const { cards, wholeList } = latest.current;
    preloader.current?.plan(preloadOrder(cards, near.current, wholeList));
  }, []);

  useEffect(() => {
    const loader = new CoverPreloader(currentPhotoCache, paprikaRunning);
    preloader.current = loader;
    const pump = () => loader.pump();
    document.addEventListener("visibilitychange", pump);
    window.addEventListener("online", pump);
    // Picks up again once an import ends, or the space it may use frees up.
    const every = setInterval(pump, 5000);
    return () => {
      loader.stop();
      preloader.current = null;
      document.removeEventListener("visibilitychange", pump);
      window.removeEventListener("online", pump);
      clearInterval(every);
    };
  }, []);

  useEffect(() => {
    latest.current = { cards, wholeList };
    replan();
  }, [cards, wholeList, replan]);

  // The recipes on screen and a screen below it, watched without drawing the page again.
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.recipeId;
          if (!id) continue;
          if (entry.isIntersecting) near.current.add(id);
          else near.current.delete(id);
        }
        // Scrolling settles before the plan changes.
        if (timer) clearTimeout(timer);
        timer = setTimeout(replan, 200);
      },
      { rootMargin: "0px 0px 100% 0px" },
    );
    for (const card of list.querySelectorAll<HTMLElement>("[data-recipe-id]")) {
      observer.observe(card);
    }
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [listRef, cards, shown, replan]);

  return useCallback((hash: string) => preloader.current?.soon(hash), []);
}
