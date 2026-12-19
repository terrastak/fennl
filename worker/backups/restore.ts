import type { BackupComparison, RestoreHow, RestoreResult } from "../../shared/backups";
import type { Database } from "../db/client";
import { accountHousehold } from "../admin/accounts";
import { holdDraftPhotos } from "../drafts/hold";
import { householdEntitlements } from "../entitlements/entitlements";
import { bump, seq } from "../sync/push";
import { historySnapshotJson, trimHistorySql } from "../versions/snapshot";
import { BACKUP_TABLES, type BackupData, type BackupTable, type Row, type Tables } from "./copy";

// Comparing a copy with the account now, and restoring it (H3, owner's choices 2026-12-09). Two
// ways, the admin choosing each time:
//
// - "missing" (Bring back only what's missing): recipes deleted since come back; recipes whose
//   words or categories changed since get the copy's version; records the copy has that are gone
//   now (categories, links, stars, notes, made-it days, photos, drafts) come back. Nothing added
//   since is removed or changed.
// - "replace" (Replace the account with the copy): every record goes back to the copy; recipes
//   added since go to Trash, other records added since are removed.
//
// Either way a recipe whose words or categories change keeps a history version first (G2), so
// today's stays in its History. Every record written gets a new server_seq so devices fetch it,
// and every field's time is set to now, so the copy's values win over changes made before. Photo
// records whose files were already deleted are left out. The statements run in batches, so a
// failure part way leaves what was done (running the restore again finishes it).

const IGNORED = new Set([
  "updated_at",
  "server_seq",
  "field_times",
  "field_by",
  "updated_by_user_id",
  "text_bytes",
  "deleted_at",
  "expunged_at",
]);

const CONTENT = [
  "title",
  "description",
  "ingredients",
  "directions",
  "times",
  "servings",
  "source",
  "notes",
  "note_links",
  "difficulty",
  "difficulty_text",
  "nutrition",
];

/** Records that name a person who must still have an account (else the record is left out). */
const NEEDS_PERSON: Partial<Record<string, string>> = {
  recipe_opinion: "user_id",
  recipe_made: "user_id",
  recipe_note: "user_id",
  recipe_draft: "user_id",
};

/** Columns naming a person, set to null when that account is gone. */
const NAMES_PERSON = ["updated_by_user_id", "added_by_user_id"];

function keyOf(table: BackupTable, row: Row): string {
  return table.key.map((k) => String(row[k])).join("\u0000");
}

function live(row: Row | undefined): row is Row {
  return !!row && row.deleted_at == null && row.expunged_at == null;
}

function same(a: Row | undefined, b: Row | undefined): boolean {
  if (!a || !b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (!IGNORED.has(k) && (a[k] ?? null) !== (b[k] ?? null)) return false;
  return true;
}

function byKey(table: BackupTable, rows: Row[]) {
  return new Map(rows.map((r) => [keyOf(table, r), r]));
}

function linksOf(tables: Tables, recipeId: string): string {
  return tables.recipe_category
    .filter((r) => r.recipe_id === recipeId && live(r))
    .map((r) => String(r.category_id))
    .sort()
    .join(",");
}

const RECIPE_TABLE = BACKUP_TABLES[1];

interface RecipeSets {
  deleted: Row[];
  changed: Row[];
  added: Row[];
}

function recipeSets(copy: Tables, now: Tables): RecipeSets {
  const recipe = RECIPE_TABLE;
  const was = byKey(recipe, copy.recipe);
  const is = byKey(recipe, now.recipe);
  const deleted: Row[] = [];
  const changed: Row[] = [];
  for (const [key, row] of was) {
    if (!live(row)) continue;
    const current = is.get(key);
    if (!live(current)) deleted.push(row);
    else if (
      CONTENT.some((c) => (row[c] ?? null) !== (current[c] ?? null)) ||
      linksOf(copy, String(row.id)) !== linksOf(now, String(row.id))
    ) {
      changed.push(row);
    }
  }
  const added = now.recipe.filter((r) => live(r) && !live(was.get(keyOf(recipe, r))));
  return { deleted, changed, added };
}

/** A copy compared with the account now. */
export function compareTables(copy: Tables, now: Tables, takenAt: number): BackupComparison {
  const sets = recipeSets(copy, now);
  const skip = new Set([...sets.deleted, ...sets.added].map((r) => String(r.id)));
  let other = 0;
  for (const table of BACKUP_TABLES) {
    if (table.name === "recipe" || table.name === "recipe_category") continue;
    const was = byKey(table, copy[table.name]);
    const is = byKey(table, now[table.name]);
    for (const key of new Set([...was.keys(), ...is.keys()])) {
      const a = was.get(key);
      const b = is.get(key);
      const either = a ?? b;
      if (!either || skip.has(String(either.recipe_id))) continue;
      if (live(a) !== live(b) || (live(a) && !same(a, b))) other += 1;
    }
  }
  const named = (r: Row) => ({ id: String(r.id), title: String(r.title ?? "") });
  return {
    takenAt: new Date(takenAt).toISOString(),
    deleted: sets.deleted.map(named),
    changed: sets.changed.map(named),
    added: sets.added.map(named),
    otherDifferences: other,
  };
}

interface Step {
  sql: (k: number) => string;
  params: unknown[];
  /** Takes a server_seq (the k-th of its batch). */
  seq: boolean;
}

/** The columns a table has now (generated ones aren't listed, so never written). */
async function columnsOf(d1: D1Database, table: string): Promise<Set<string>> {
  const { results } = await d1.prepare(`pragma table_info(${table})`).all<{ name: string }>();
  return new Set(results.map((r) => r.name));
}

function stamped(fieldTimes: unknown, now: number): string | null {
  if (typeof fieldTimes !== "string") return null;
  try {
    const times = JSON.parse(fieldTimes) as Record<string, number>;
    return JSON.stringify(Object.fromEntries(Object.keys(times).map((k) => [k, now])));
  } catch {
    return null;
  }
}

/** Writes the copy's record (inserted, or over the one there now). */
function upsert(table: BackupTable, row: Row, columns: Set<string>, now: number): Step {
  const values: Row = { ...row, updated_at: now };
  if (columns.has("field_times")) values.field_times = stamped(row.field_times, now) ?? "{}";
  if (table.name === "recipe") values.expunged_at = null;
  const cols = Object.keys(values).filter((c) => columns.has(c) && c !== "server_seq");
  const marks = cols.map((_, i) => `?${i + 1}`);
  const update = cols
    .filter((c) => !(table.key as readonly string[]).includes(c))
    .map((c) => `${c} = excluded.${c}`);
  return {
    sql: (k) =>
      `insert into ${table.name} (${cols.join(", ")}, server_seq)
        values (${marks.join(", ")}, ${seq(k)})
        on conflict (${table.key.join(", ")}) do update set ${update.join(", ")},
          server_seq = excluded.server_seq`,
    params: cols.map((c) => values[c] ?? null),
    seq: true,
  };
}

/** Removes a record added since: a recipe to Trash, a draft deleted, anything else tombstoned. */
function removeSteps(table: BackupTable, row: Row, columns: Set<string>, now: number): Step[] {
  const where = table.key.map((k, i) => `${k} = ?${i + 2}`).join(" and ");
  const params = [now, ...table.key.map((k) => row[k])];
  if (table.name === "recipe_draft") {
    const hold = holdDraftPhotos(where, params, now);
    return [
      { sql: () => hold.sql, params: hold.params, seq: false },
      { sql: () => `delete from recipe_draft where ${where}`, params, seq: false },
    ];
  }
  const times = columns.has("field_times")
    ? `, field_times = json_set(coalesce(field_times, '{}'), '$.deleted', ?1)`
    : "";
  return [
    {
      sql: (k) =>
        `update ${table.name} set deleted_at = ?1, updated_at = ?1${times}, server_seq = ${seq(k)}
          where ${where} and deleted_at is null`,
      params,
      seq: true,
    },
  ];
}

function versionSteps(
  recipeId: unknown,
  ownerId: string,
  now: number,
  keep: number | null,
): Step[] {
  const steps: Step[] = [
    {
      sql: () => `insert into recipe_version (id, recipe_id, owner_user_id, snapshot, reason,
          author_user_id, created_at)
        select lower(hex(randomblob(16))), recipe.id, recipe.owner_user_id,
          ${historySnapshotJson("recipe")}, 'edit', ?2, ?3
        from recipe where recipe.id = ?1 and recipe.expunged_at is null`,
      params: [recipeId, ownerId, now],
      seq: false,
    },
  ];
  if (keep !== null) {
    steps.push({ sql: () => trimHistorySql("?1", keep), params: [recipeId], seq: false });
  }
  return steps;
}

/** The plan's history_versions_kept for the account's household (U66); null: no limit. */
async function historyKept(db: Database, userId: string): Promise<number | null> {
  const household = await accountHousehold(db, userId);
  if (!household) return null;
  return (await householdEntitlements(db, household.id)).history_versions_kept;
}

async function runSteps(d1: D1Database, steps: Step[]) {
  for (let i = 0; i < steps.length; i += 40) {
    const some = steps.slice(i, i + 40);
    let k = 0;
    const statements = some.map((s) => d1.prepare(s.sql(s.seq ? ++k : 0)).bind(...s.params));
    if (k > 0) {
      const b = bump(k);
      statements.push(d1.prepare(b.sql).bind(...b.params));
    }
    await d1.batch(statements);
  }
}

async function existing(
  d1: D1Database,
  sql: (marks: string) => string,
  ids: string[],
  lead: unknown[] = [],
) {
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += 90) {
    const some = ids.slice(i, i + 90);
    const marks = some.map((_, k) => `?${k + 1 + lead.length}`).join(", ");
    const { results } = await d1
      .prepare(sql(marks))
      .bind(...lead, ...some)
      .all<{ v: string }>();
    for (const r of results) found.add(r.v);
  }
  return found;
}

/** Restores the copy to the account, one way or the other. */
export async function restoreBackup(
  db: Database,
  copy: BackupData,
  now: Tables,
  how: RestoreHow,
  at = Date.now(),
): Promise<RestoreResult> {
  const d1 = db.$client;
  const ownerId = copy.userId;
  const keep = await historyKept(db, ownerId);
  const sets = recipeSets(copy.tables, now);
  const broughtBack = new Set(sets.deleted.map((r) => String(r.id)));
  const changed = new Set(sets.changed.map((r) => String(r.id)));
  const result: RestoreResult = {
    broughtBack: broughtBack.size,
    changed: changed.size,
    toTrash: 0,
    otherRecords: 0,
    photosGone: 0,
  };

  // People the copy names who no longer have an account, and photos whose files are gone.
  const people = new Set<string>();
  for (const table of BACKUP_TABLES) {
    for (const row of copy.tables[table.name]) {
      for (const c of [NEEDS_PERSON[table.name], ...NAMES_PERSON]) {
        if (c && typeof row[c] === "string") people.add(row[c] as string);
      }
    }
  }
  const here = await existing(d1, (m) => `select id as v from user where id in (${m})`, [
    ...people,
  ]);
  const hashes = [...new Set(copy.tables.recipe_photo.map((r) => String(r.image_hash)))];
  const files = await existing(
    d1,
    (m) => `select hash as v from image where owner_user_id = ?1 and purged_at is null
      and hash in (${m})`,
    hashes,
    [ownerId],
  );

  const versions: Step[] = [];
  const writes: Step[] = [];
  const photosBack = new Set<string>();
  for (const table of BACKUP_TABLES) {
    const columns = await columnsOf(d1, table.name);
    const was = byKey(table, copy.tables[table.name]);
    const is = byKey(table, now[table.name]);
    for (const [key, row] of was) {
      const current = is.get(key);
      const recipeId = String(table.name === "recipe" ? row.id : row.recipe_id);
      // Does this record go back to the copy's?
      let write: boolean;
      if (table.name === "recipe") {
        write =
          broughtBack.has(recipeId) ||
          changed.has(recipeId) ||
          (how === "replace" &&
            (live(row) !== live(current) || (live(row) && !same(row, current))));
      } else if (
        how === "replace" ||
        (table.name === "recipe_category" && (broughtBack.has(recipeId) || changed.has(recipeId)))
      ) {
        write = live(row) ? !live(current) || !same(row, current) : live(current);
      } else {
        write = live(row) && !live(current);
      }
      if (!write) continue;
      if (!live(row)) {
        // Removed in the copy and there now: removed again.
        if (current) writes.push(...removeSteps(table, current, columns, at));
        if (table.name === "recipe") result.toTrash += 1;
        else result.otherRecords += 1;
        continue;
      }
      const needs = NEEDS_PERSON[table.name];
      if (needs && !here.has(String(row[needs]))) continue;
      const fixed: Row = { ...row };
      for (const c of NAMES_PERSON) {
        if (typeof fixed[c] === "string" && !here.has(fixed[c] as string)) fixed[c] = null;
      }
      if (table.name === "recipe_photo") {
        if (!files.has(String(row.image_hash))) {
          result.photosGone += 1;
          continue;
        }
        photosBack.add(String(row.image_hash));
      }
      if (table.name === "recipe" && live(current))
        versions.push(...versionSteps(row.id, ownerId, at, keep));
      writes.push(upsert(table, fixed, columns, at));
      if (table.name !== "recipe") result.otherRecords += 1;
    }
    if (how !== "replace") {
      // A changed or brought-back recipe's categories are the copy's: links added since go.
      if (table.name === "recipe_category") {
        for (const [key, row] of is) {
          const recipeId = String(row.recipe_id);
          if (!live(row) || was.has(key)) continue;
          if (!broughtBack.has(recipeId) && !changed.has(recipeId)) continue;
          writes.push(...removeSteps(table, row, columns, at));
          result.otherRecords += 1;
        }
      }
      continue;
    }
    // Replace: what was added since goes.
    for (const [key, row] of is) {
      if (!live(row) || was.has(key)) continue;
      writes.push(...removeSteps(table, row, columns, at));
      if (table.name === "recipe") result.toTrash += 1;
      else result.otherRecords += 1;
    }
  }
  // Their files are kept again (a removed photo's file waits 7 days before it's deleted).
  const backHashes = [...photosBack];
  for (let i = 0; i < backHashes.length; i += 90) {
    const some = backHashes.slice(i, i + 90);
    writes.push({
      sql: () => `update image set deleted_at = null where owner_user_id = ?1
        and purged_at is null and hash in (${some.map((_, k) => `?${k + 2}`).join(", ")})`,
      params: [ownerId, ...some],
      seq: false,
    });
  }
  await runSteps(d1, versions);
  await runSteps(d1, writes);
  return result;
}
