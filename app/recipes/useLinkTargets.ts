import { useCallback, useMemo } from "react";
import { wouldLoop } from "../../shared/subRecipes";
import type { RecipeSummary } from "../sync/dbProtocol";
import { useRecipeLinks, useRecipeList } from "../sync/useSync";

/**
 * The recipes a line of `recipeId` (an ingredient, a step or a note's line; U28 part 2) can link
 * to, for the box's link menu and finder: the household's recipes (new recipes still drafts left
 * out), never the recipe itself or one that already uses it, directly or through its own links,
 * so links never go round in a circle. A linked recipe not among them is in Trash or gone.
 * The recipe itself isn't among them, so the finder never names it as one that would loop. While
 * the links between recipes are still loading, any recipe can be picked (as before U28).
 */
export function useLinkTargets(recipeId: string): {
  recipes: readonly RecipeSummary[];
  canLinkTo: (id: string) => boolean;
} {
  const list = useRecipeList();
  const links = useRecipeLinks();
  const recipes = useMemo(() => (list ?? []).filter((r) => r.id !== recipeId), [list, recipeId]);
  const canLinkTo = useCallback(
    (id: string) =>
      id !== recipeId && (links === null || !wouldLoop(recipeId, id, (rid) => links[rid] ?? [])),
    [recipeId, links],
  );
  return { recipes, canLinkTo };
}
