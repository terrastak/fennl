import { RECIPE_FIELDS } from "../../shared/recipe";
import { HISTORY_RULES } from "../../shared/versions";

// A recipe as it is, as JSON built by the database from its row (phases E13 and G2), so a version
// is kept from the row itself in one statement, never read and written back.

const COLUMNS: Record<(typeof RECIPE_FIELDS)[number], { column: string; json: boolean }> = {
  title: { column: "title", json: false },
  description: { column: "description", json: false },
  ingredients: { column: "ingredients", json: true },
  directions: { column: "directions", json: true },
  times: { column: "times", json: true },
  servings: { column: "servings", json: true },
  source: { column: "source", json: true },
  notes: { column: "notes", json: false },
  difficulty: { column: "difficulty", json: false },
  difficultyText: { column: "difficulty_text", json: false },
  nutrition: { column: "nutrition", json: true },
  noteLinks: { column: "note_links", json: true },
};

/** The recipe's content (every RECIPE_FIELDS field) from the row named `alias`. */
export function contentJson(alias: string): string {
  return `json_object(${RECIPE_FIELDS.map((field) => {
    const { column, json } = COLUMNS[field];
    return `'${field}', ${json ? `json(${alias}.${column})` : `${alias}.${column}`}`;
  }).join(", ")})`;
}

/**
 * A history version's snapshot (G2) from the row named `alias`: its content, the categories it's
 * filed under, and when and by whom each field last changed.
 */
export function historySnapshotJson(alias: string): string {
  return `json_object('content', ${contentJson(alias)}, 'opinion', null,
    'categories', json((select coalesce(json_group_array(rc.category_id), '[]')
      from recipe_category rc where rc.recipe_id = ${alias}.id and rc.deleted_at is null)),
    'fieldTimes', json(coalesce(${alias}.field_times, '{}')),
    'fieldBy', json(coalesce(${alias}.field_by, '{}')))`;
}

/**
 * Keeps no more than HISTORY_RULES.keep history versions of a recipe, the most recent (a Paprika
 * update's version waiting to be decided on stays). `recipeId` is a bound parameter's marker.
 */
export function trimHistorySql(recipeId: string): string {
  return `delete from recipe_version where recipe_id = ${recipeId} and reason = 'edit'
    and id not in (select id from recipe_version where recipe_id = ${recipeId} and reason = 'edit'
      order by created_at desc limit ${HISTORY_RULES.keep})`;
}
