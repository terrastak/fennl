import type { RecipeSummary } from "./dbProtocol";

// The recipe list read again (after every change to the local copy) keeps each recipe that
// didn't change as the very same object (U34), so its card isn't drawn again, and the whole list
// when nothing changed. Drawing a long list again for every page fetched after an import made it
// slow to scroll.

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Whether two readings of a recipe show the same. */
export function sameSummary(a: RecipeSummary, b: RecipeSummary): boolean {
  const keys = Object.keys(b) as (keyof RecipeSummary)[];
  return keys.length === Object.keys(a).length && keys.every((key) => sameValue(a[key], b[key]));
}

/** The list read again, reusing what didn't change from the one before. */
export function keepSame(before: RecipeSummary[] | null, after: RecipeSummary[]): RecipeSummary[] {
  if (!before) return after;
  const old = new Map(before.map((recipe) => [recipe.id, recipe]));
  let unchanged = before.length === after.length;
  const next = after.map((recipe, i) => {
    const was = old.get(recipe.id);
    const kept = was && sameSummary(was, recipe) ? was : recipe;
    if (kept !== before[i]) unchanged = false;
    return kept;
  });
  return unchanged ? before : next;
}
