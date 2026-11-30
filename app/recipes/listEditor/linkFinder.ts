/**
 * Finding a recipe to link a line to (F3, U27; the editor box's finder, U28 owner's choice
 * 2026-11-29): recipes ranked by how well their titles match the line, or, once something is
 * typed, the recipes whose titles have it; or, after Show all (U28 part 2, the owner's request
 * 2026-11-29), every recipe that can be linked, A to Z. Pure, for the box's floating finder
 * (LinkPopover.tsx).
 */

import { minutesText } from "../../../shared/recipeText";

export interface LinkRecipe {
  id: string;
  title: string;
}

/** A to Z as people read it (localeCompare's order, made once: quick over thousands of titles). */
const byTitle = new Intl.Collator().compare;

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3);

/** How well a recipe's title matches a line: how many of its words the line has. */
export function likeness(title: string, line: string): number {
  const said = new Set(words(line));
  return words(title).filter(
    (w) => said.has(w) || said.has(`${w}s`) || said.has(w.replace(/s$/u, "")),
  ).length;
}

/**
 * The recipes to offer for `line`: with nothing typed, those whose titles share a word with the
 * line, best first; with `query`, those whose titles have it, best match to the line first.
 * `allowed` leaves out the recipe itself and any that would make a loop.
 */
export function rankRecipes<R extends LinkRecipe>(
  recipes: readonly R[],
  line: string,
  query: string,
  allowed: (id: string) => boolean = () => true,
  limit = 6,
): R[] {
  const q = query.trim().toLowerCase();
  return recipes
    .filter((r) => allowed(r.id))
    .map((recipe) => ({ recipe, score: likeness(recipe.title, line) }))
    .filter(({ recipe, score }) => (q ? recipe.title.toLowerCase().includes(q) : score > 0))
    .sort((a, b) => b.score - a.score || byTitle(a.recipe.title, b.recipe.title))
    .slice(0, limit)
    .map(({ recipe }) => recipe);
}

/**
 * Show all: every recipe `allowed` lets the line link to, A to Z, narrowed to the titles that have
 * `query` when something is typed. No limit: the finder shows them a page at a time.
 */
export function allRecipes<R extends LinkRecipe>(
  recipes: readonly R[],
  query: string,
  allowed: (id: string) => boolean = () => true,
): R[] {
  const q = query.trim().toLowerCase();
  return recipes
    .filter((r) => allowed(r.id) && (!q || r.title.toLowerCase().includes(q)))
    .sort((a, b) => byTitle(a.title, b.title) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * A match's name for screen readers: its title, then what tells it from another recipe of the
 * same name, as its card shows them: who added it (no one named for the person's own), stars,
 * time, categories, and a favorite.
 */
export function matchName(recipe: {
  title: string;
  addedBy: string | null;
  myRating: number | null;
  totalMinutes: number | null;
  categories: readonly string[];
  favorite: boolean;
}): string {
  const stars = recipe.myRating ?? 0;
  return [
    recipe.title,
    recipe.addedBy,
    stars > 0 ? `${stars} ${stars === 1 ? "star" : "stars"}` : null,
    recipe.totalMinutes !== null ? minutesText(recipe.totalMinutes) : null,
    ...recipe.categories,
    recipe.favorite ? "Favorite" : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The link icon's drawing (a 16 by 16 box), for the margin's link mark and its menu. */
export const LINK_PATH =
  "M6.5 9.5a3 3 0 0 0 4.24 0l2.12-2.12a3 3 0 0 0-4.24-4.24l-.7.7M9.5 6.5a3 3 0 0 0-4.24 0L3.14 8.62a3 3 0 0 0 4.24 4.24l.7-.7";
