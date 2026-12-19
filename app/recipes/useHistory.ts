import { useEffect, useState } from "react";
import type { RecipeVersion } from "../../shared/versions";
import type { CategoryTree } from "../categories/tree";
import type { RecipeDetail } from "../sync/dbProtocol";
import { firstName } from "./format";
import { historyRows, restoredFrom, restoredText } from "./history";
import { recipeHistory } from "./versionsApi";

// Version history's data for the recipe page (G2): the versions, fetched while history is open,
// and what the panel's rows say.

/** The time now (outside components, which mustn't read the clock as they draw). */
const clock = () => Date.now();

export interface History {
  versions: RecipeVersion[] | null;
  limited: boolean;
  /** Older versions of it are no longer kept (U66). */
  full: boolean;
  failed: boolean;
}

/** The recipe's versions, fetched while history is open and again when the recipe changes. */
export function useHistory(recipeId: string, updatedAt: string, active: boolean): History {
  const [state, setState] = useState<History>({
    versions: null,
    limited: false,
    full: false,
    failed: false,
  });
  useEffect(() => {
    if (!active) return;
    let live = true;
    void recipeHistory(recipeId).then((answer) => {
      if (!live) return;
      setState(
        answer
          ? {
              versions: answer.versions.filter((v) => v.reason === "edit"),
              limited: answer.limited,
              full: answer.full === true,
              failed: false,
            }
          : { versions: null, limited: false, full: false, failed: true },
      );
    });
    return () => {
      live = false;
    };
  }, [recipeId, updatedAt, active]);
  return state;
}

/** The categories a recipe is filed under now, by id. */
export const categoriesOf = (tree: CategoryTree | null, recipeId: string): string[] | undefined =>
  tree ? tree.links.filter((l) => l.recipeId === recipeId).map((l) => l.categoryId) : undefined;

/** The panel's rows and what Now says, worked out from the versions. */
export function historyView(detail: RecipeDetail, history: History, tree: CategoryTree | null) {
  const me = detail.members[0]?.userId ?? "";
  const names = new Map(detail.members.map((m) => [m.userId, firstName(m.name)]));
  const nameOf = (userId: string) => (userId === me ? "You" : (names.get(userId) ?? null));
  const now = clock();
  const rows = history.versions
    ? historyRows(history.versions, detail.recipe, nameOf, now, history.full)
    : [];
  const restored = restoredFrom(rows, detail.recipe, categoriesOf(tree, detail.recipe.id));
  return { rows, nowText: restored ? restoredText(restored, now) : "" };
}
