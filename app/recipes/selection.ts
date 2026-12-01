import type { Plan, PlanContext } from "../categories/tree";
import { activeSyncClient } from "../sync/useSync";

// Choosing recipes in the list (U31): the changes Select's options make, for SelectTools.

/** Who is changing the categories, and when. */
export function planContext(): PlanContext {
  return { me: activeSyncClient()?.userId ?? "", now: Date.now() };
}

/** Moving the chosen recipes to Trash, with its undo (they come back as they were). */
export function trashPlan(ids: string[], now: number): Plan {
  return {
    changes: ids.map((id) => ({ kind: "recipe", id, fields: {}, deleted: true, changedAt: now })),
    undo: ids.map((id) => ({ kind: "recipe", id, fields: {}, deleted: false, changedAt: now })),
  };
}
