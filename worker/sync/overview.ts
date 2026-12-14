import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  categoryPaths,
  type OverviewResponse,
  type PhotoRef,
  type RecipeSummary,
} from "../../shared/recipeList";
import type { PullResponse } from "../../shared/sync";
import type { Database } from "../db/client";
import {
  category,
  recipe,
  recipeCategory,
  recipeMade,
  recipeNote,
  recipeOpinion,
  recipePhoto,
} from "../db/schema";
import {
  householdPeople,
  toCategory,
  toMade,
  toNote,
  toOpinion,
  toPhoto,
  toRecipe,
  toRecipeCategory,
} from "./pull";

// A device with no copy yet (a new device, or one the browser cleared) shows the whole recipe
// list at once from this, while the recipes themselves download page by page (owner's request
// 2026-12-14: the recipe box must appear in under a second, never empty). Only what the list
// shows, worked out in the database: a few hundred bytes a recipe. A recipe opened before its
// page arrives is fetched on its own (`oneRecipe`).

type Row = [
  id: string,
  owner: string,
  title: string,
  createdAt: number,
  updatedAt: number,
  total: number | null,
  prep: number | null,
  cook: number | null,
  servings: number | null,
  sourceName: string | null,
  sourceUrl: string | null,
  hasNutrition: number,
  importRun: string | null,
];

const asNumber = (value: unknown) => (typeof value === "number" ? value : null);
const asText = (value: unknown) => (typeof value === "string" && value ? value : null);

/** Every recipe of the household not in Trash, as the list shows it, for the caller. */
export async function recipeOverview(
  db: Database,
  householdId: string,
  callerId: string,
): Promise<OverviewResponse> {
  const members = await householdPeople(db, householdId, callerId);
  const owners = members.map((m) => m.userId);
  if (owners.length === 0) return { members, categories: [], recipes: [] };
  const d1 = db.$client;
  const inOwners = owners.map((_, i) => `?${i + 2}`).join(", ");
  const statement = (sql: string) => d1.prepare(sql).bind(callerId, ...owners);
  const [recipes, links, mine, made, photos] = await d1.batch([
    statement(
      `select id, owner_user_id, title, created_at, updated_at,
         json_extract(times, '$.total.minutes') as total,
         json_extract(times, '$.prep.minutes') as prep,
         json_extract(times, '$.cook.minutes') as cook,
         json_extract(servings, '$.count') as serves,
         json_extract(source, '$.name') as source_name,
         json_extract(source, '$.url') as source_url,
         nutrition is not null as has_nutrition,
         json_extract(import, '$.run') as import_run
       from recipe where owner_user_id in (${inOwners}) and deleted_at is null`,
    ),
    statement(
      `select recipe_id, category_id from recipe_category
       where owner_user_id in (${inOwners}) and deleted_at is null`,
    ),
    statement(
      `select recipe_id, rating, favorite from recipe_opinion
       where user_id = ?1 and owner_user_id in (${inOwners}) and deleted_at is null`,
    ),
    statement(
      `select recipe_id, max(made_on) as made_on from recipe_made
       where owner_user_id in (${inOwners}) and deleted_at is null group by recipe_id`,
    ),
    statement(
      `select recipe_id, image_hash, width, height, sort_order, id from recipe_photo
       where owner_user_id in (${inOwners}) and deleted_at is null and role = 'photo'`,
    ),
  ]);
  const categoryRows = await db
    .select()
    .from(category)
    .where(and(inArray(category.ownerUserId, owners), isNull(category.deletedAt)))
    .all();
  const categories = categoryRows.map(toCategory);
  const rows = <T>(result: D1Result<unknown> | undefined) =>
    ((result?.results ?? []) as unknown[]).map((row) => Object.values(row as object) as T);

  const paths = categoryPaths(categories);
  const pathsOf = new Map<string, string[]>();
  for (const [recipeId, categoryId] of rows<[string, string]>(links)) {
    const path = paths.get(categoryId);
    if (path) pathsOf.set(recipeId, [...(pathsOf.get(recipeId) ?? []), path]);
  }
  for (const list of pathsOf.values()) list.sort((a, b) => a.localeCompare(b));
  const opinions = new Map(
    rows<[string, number | null, number]>(mine).map(([id, rating, favorite]) => [
      id,
      { rating, favorite: Boolean(favorite) },
    ]),
  );
  const lastMade = new Map(rows<[string, string]>(made));
  // The cover is the first gallery photo, as the device works it out (dbWorker's covers).
  const covers = new Map<string, { ref: PhotoRef; order: number; id: string }>();
  for (const [recipeId, hash, width, height, order, id] of rows<
    [string, string, number, number, number, string]
  >(photos)) {
    const best = covers.get(recipeId);
    if (best && (best.order < order || (best.order === order && best.id.localeCompare(id) <= 0))) {
      continue;
    }
    covers.set(recipeId, { ref: { hash, width, height }, order, id });
  }
  const names = new Map(members.map((m) => [m.userId, m.name]));

  const list = rows<Row>(recipes).map(
    ([
      id,
      owner,
      title,
      createdAt,
      updatedAt,
      total,
      prep,
      cook,
      servings,
      name,
      url,
      nutrition,
      run,
    ]): RecipeSummary => ({
      id,
      title,
      ownerUserId: owner,
      createdAt: new Date(createdAt).toISOString(),
      updatedAt: new Date(updatedAt).toISOString(),
      totalMinutes: asNumber(total),
      categories: pathsOf.get(id) ?? [],
      addedBy: owner === callerId ? null : (names.get(owner) ?? null),
      myRating: opinions.get(id)?.rating ?? null,
      favorite: opinions.get(id)?.favorite ?? false,
      cover: covers.get(id)?.ref ?? null,
      prepMinutes: asNumber(prep),
      cookMinutes: asNumber(cook),
      servings: asNumber(servings),
      sourceName: asText(name),
      sourceUrl: asText(url),
      hasNutrition: Boolean(nutrition),
      lastMadeOn: lastMade.get(id) ?? null,
      importRun: asText(run),
    }),
  );
  return { members, categories, recipes: list };
}

/**
 * One recipe with everything about it, as a fetch would bring it, for a recipe opened before the
 * first download reached it; null when it isn't the household's. No cursors: the download
 * still brings everything in order.
 */
export async function oneRecipe(
  db: Database,
  householdId: string,
  callerId: string,
  recipeId: string,
): Promise<Omit<PullResponse, "usage"> | null> {
  const members = await householdPeople(db, householdId, callerId);
  const owners = members.map((m) => m.userId);
  const found = await db.select().from(recipe).where(eq(recipe.id, recipeId)).get();
  if (!found || !owners.includes(found.ownerUserId)) return null;
  const owner = found.ownerUserId;
  const [opinions, made, notes, categories, links, photos] = await db.batch([
    db.select().from(recipeOpinion).where(eq(recipeOpinion.recipeId, recipeId)),
    db.select().from(recipeMade).where(eq(recipeMade.recipeId, recipeId)),
    db.select().from(recipeNote).where(eq(recipeNote.recipeId, recipeId)),
    db.select().from(category).where(eq(category.ownerUserId, owner)),
    db.select().from(recipeCategory).where(eq(recipeCategory.recipeId, recipeId)),
    db.select().from(recipePhoto).where(eq(recipePhoto.recipeId, recipeId)),
  ]);
  return {
    members,
    recipes: [toRecipe(found)],
    opinions: opinions.map(toOpinion),
    made: made.map(toMade),
    notes: notes.map(toNote),
    categories: categories.map(toCategory),
    recipeCategories: links.map(toRecipeCategory),
    photos: photos.map(toPhoto),
    cursors: {},
    more: false,
  };
}
