import type { RecipeSummary } from "../sync/dbProtocol";

// The recipe list's orders. A to Z is the order the device's copy hands the list (U43's rule,
// shared/titleOrder.ts); the others are worked out here, recipes that tie keeping A to Z among
// themselves. U43 part 2 (owner's choice 2026-12-05) adds total time (quickest first), the
// person's stars (best first) and last made (longest ago first, for "what haven't we had in a
// while"); recipes with no time, no stars or never made come after the rest.

export type SortBy = "title" | "newest" | "changed" | "time" | "rating" | "made";

/** The names in the sort menu: short, as the bar shares its line (U43). */
export const SORTS: { value: SortBy; short: string }[] = [
  { value: "title", short: "A to Z" },
  { value: "newest", short: "Newest" },
  { value: "changed", short: "Changed" },
  { value: "time", short: "Quickest" },
  { value: "rating", short: "Top rated" },
  { value: "made", short: "Last made" },
];

export function isSortBy(value: unknown): value is SortBy {
  return SORTS.some((s) => s.value === value);
}

/** Recipes with a value first, in order; those without after, A to Z. */
function byValue<T>(
  recipes: RecipeSummary[],
  value: (recipe: RecipeSummary) => T | null,
  compare: (a: T, b: T) => number,
): RecipeSummary[] {
  const known: [RecipeSummary, T][] = [];
  const unknown: RecipeSummary[] = [];
  for (const recipe of recipes) {
    const v = value(recipe);
    if (v === null) unknown.push(recipe);
    else known.push([recipe, v]);
  }
  // Array.prototype.sort is stable, so ties keep A to Z.
  known.sort((a, b) => compare(a[1], b[1]));
  return [...known.map(([recipe]) => recipe), ...unknown];
}

export function sortRecipes(recipes: RecipeSummary[], by: SortBy): RecipeSummary[] {
  switch (by) {
    case "title":
      return recipes;
    case "newest":
      return [...recipes].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case "changed":
      return [...recipes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    case "time":
      return byValue(
        recipes,
        (r) => r.totalMinutes,
        (a, b) => a - b,
      );
    case "rating":
      return byValue(
        recipes,
        (r) => (r.myRating && r.myRating > 0 ? r.myRating : null),
        (a, b) => b - a,
      );
    case "made":
      return byValue(
        recipes,
        (r) => r.lastMadeOn,
        (a, b) => a.localeCompare(b),
      );
  }
}
