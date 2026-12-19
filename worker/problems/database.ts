import {
  databaseForecast,
  partOf,
  type DatabaseDay,
  type DatabasePart,
  type LargeAccount,
} from "../../shared/databaseSize";
import {
  HISTORY_PACE_DAYS,
  historyWatch,
  type HistoryCount,
  type HistoryWatch,
} from "../../shared/historyWatch";
import { SERVICE_LIMITS, type DatabaseStatus } from "../../shared/problems";
import { accountHousehold } from "../admin/accounts";
import type { Database } from "../db/client";
import { householdEntitlements } from "../entitlements/entitlements";
import { recordProblem } from "./record";

// The database's size once a day (owner's request 2026-12-18): measured by the hourly job's first
// run of each day (UTC), so Records › Problems shows growth, a forecast, what takes the space and
// the largest accounts without scanning anything when the page opens.

const DAY = 24 * 60 * 60 * 1000;
const dayText = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The database's size in bytes, as D1 reports it after a query (null where it doesn't). */
export async function databaseBytes(db: Database): Promise<number | null> {
  const result = await db.$client.prepare("select 1").run();
  const size = (result.meta as { size_after?: number }).size_after;
  return typeof size === "number" ? size : null;
}

/** Tables D1 or SQLite keep for themselves: not measured. */
const OWN_TABLES = /^(sqlite_|_cf_|d1_migrations$)/;

/** SQL for a name inside double quotes. */
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Bytes by group: the length of every value in every table's rows. */
async function measureParts(db: Database): Promise<Partial<Record<DatabasePart, number>>> {
  const d1 = db.$client;
  const tables = (
    await d1.prepare(`select name from sqlite_master where type = 'table'`).all<{ name: string }>()
  ).results
    .map((row) => row.name)
    .filter((name) => !OWN_TABLES.test(name));
  const infos = await d1.batch<{ name: string }>(
    tables.map((table) => d1.prepare(`pragma table_info(${quoted(table)})`)),
  );
  const sums = await d1.batch<{ bytes: number | null }>(
    tables.map((table, i) => {
      const columns = (infos[i]?.results ?? []).map(
        (c) => `coalesce(length(${quoted(c.name)}), 0)`,
      );
      return d1.prepare(
        `select sum(${columns.length > 0 ? columns.join(" + ") : "0"}) as bytes from ${quoted(table)}`,
      );
    }),
  );
  const parts: Partial<Record<DatabasePart, number>> = {};
  tables.forEach((table, i) => {
    const bytes = sums[i]?.results[0]?.bytes ?? 0;
    const part = partOf(table);
    parts[part] = (parts[part] ?? 0) + bytes;
  });
  return parts;
}

/** The 5 accounts with the most recipe text, version history and drafts. */
async function largestAccounts(db: Database): Promise<LargeAccount[]> {
  const rows = await db.$client
    .prepare(
      `select owner as userId, sum(bytes) as bytes, sum(recipes) as recipes from (
         select owner_user_id as owner, coalesce(text_bytes, 0) as bytes, 1 as recipes
           from recipe where expunged_at is null
         union all
         select owner_user_id, length(snapshot), 0 from recipe_version
         union all
         select user_id, length(content), 0 from recipe_draft
       ) group by owner order by bytes desc limit 5`,
    )
    .all<LargeAccount>();
  return rows.results;
}

/** Recipes with this many history versions or more are looked at (fewer can't be near). */
const HISTORY_FLOOR = 5;
/** People whose plan is looked up, at most, the most versions first. */
const HISTORY_OWNERS = 300;

/**
 * Version history near its limit (U66): every recipe with a few versions or more, with its pace
 * over the last 90 days and its owner's plan's history_versions_kept.
 */
async function measureHistory(db: Database, now: number): Promise<HistoryWatch> {
  const rows = await db.$client
    .prepare(
      `select r.owner_user_id as ownerId, count(*) as count,
          sum(case when v.created_at >= ?1 then 1 else 0 end) as recent,
          r.history_trimmed_at is not null as trimmed
        from recipe_version v join recipe r on r.id = v.recipe_id
        where v.reason = 'edit' and r.expunged_at is null and r.deleted_at is null
        group by v.recipe_id
        having count(*) >= ?2 or r.history_trimmed_at is not null
        order by count(*) desc`,
    )
    .bind(now - HISTORY_PACE_DAYS * DAY, HISTORY_FLOOR)
    .all<{ ownerId: string; count: number; recent: number; trimmed: number }>();
  const owners = [...new Set(rows.results.map((r) => r.ownerId))].slice(0, HISTORY_OWNERS);
  const limits = new Map<string, number | null>();
  for (const owner of owners) {
    const household = await accountHousehold(db, owner);
    limits.set(
      owner,
      household ? (await householdEntitlements(db, household.id)).history_versions_kept : null,
    );
  }
  const recipes: HistoryCount[] = rows.results.flatMap((row) =>
    limits.has(row.ownerId)
      ? [
          {
            ownerId: row.ownerId,
            count: row.count,
            recent: row.recent,
            trimmed: Boolean(row.trimmed),
            limit: limits.get(row.ownerId) ?? null,
          },
        ]
      : [],
  );
  return historyWatch(recipes, now);
}

/** Names and addresses for people, by id. */
async function people(
  db: Database,
  ids: string[],
): Promise<Map<string, { name: string; email: string }>> {
  const found = new Map<string, { name: string; email: string }>();
  for (let i = 0; i < ids.length; i += 90) {
    const some = ids.slice(i, i + 90);
    const rows = await db.$client
      .prepare(
        `select id, name, email from user where id in (${some.map((_, k) => `?${k + 1}`).join(", ")})`,
      )
      .bind(...some)
      .all<{ id: string; name: string; email: string }>();
    for (const row of rows.results) found.set(row.id, { name: row.name, email: row.email });
  }
  return found;
}

/**
 * The owner is emailed once a person has a recipe whose history is full or likely to fill within
 * a month (U66), through Records › Problems: one kind per person, so once each.
 */
async function noteHistory(db: Database, watch: HistoryWatch, now: number) {
  const soon = new Date(now + 31 * DAY).toISOString().slice(0, 10);
  const due = watch.people.filter((p) => p.full > 0 || (p.soonest !== null && p.soonest <= soon));
  if (due.length === 0) return;
  const names = await people(
    db,
    due.map((p) => p.userId),
  );
  for (const person of due) {
    const who = names.get(person.userId);
    if (!who) continue;
    await recordProblem(
      db,
      {
        source: "limits",
        key: `limits-history-${person.userId}`,
        title: `${who.name || who.email}’s recipe history is ${person.full > 0 ? "full" : "nearly full"}`,
        place: "Version history",
        detail: `${who.email}: ${person.full} ${person.full === 1 ? "recipe" : "recipes"} full, ${person.near} near${
          person.soonest ? `; the next likely full on ${person.soonest}` : ""
        }. Records › Problems › Database lists them.`,
      },
      now,
    );
  }
}

/** Today's measure, once a day (the hourly job); false when today's is already kept. */
export async function saveDatabaseDay(db: Database, now = Date.now()): Promise<boolean> {
  const day = dayText(now);
  const done = await db.$client
    .prepare(`select 1 from database_day where day = ?1`)
    .bind(day)
    .first();
  if (done) return false;
  const [bytes, parts, largest, history] = await Promise.all([
    databaseBytes(db),
    measureParts(db),
    largestAccounts(db),
    measureHistory(db, now),
  ]);
  if (bytes === null) return false;
  await db.$client
    .prepare(
      `insert or ignore into database_day (day, bytes, parts, largest, history, created_at)
       values (?1, ?2, ?3, ?4, ?5, ?6)`,
    )
    .bind(day, bytes, JSON.stringify(parts), JSON.stringify(largest), JSON.stringify(history), now)
    .run();
  await noteHistory(db, history, now);
  return true;
}

/** What Records › Problems shows about the database: now, its growth, parts and largest. */
export async function databaseStatus(db: Database, now = Date.now()): Promise<DatabaseStatus> {
  const [bytes, rows] = await Promise.all([
    databaseBytes(db),
    db.$client
      .prepare(
        `select day, bytes, parts, largest, history from database_day where day >= ?1
          order by day desc`,
      )
      .bind(dayText(now - 31 * DAY))
      .all<{
        day: string;
        bytes: number;
        parts: string;
        largest: string;
        history: string | null;
      }>(),
  ]);
  const days: DatabaseDay[] = rows.results.map((row) => ({
    day: row.day,
    bytes: row.bytes,
    parts: JSON.parse(row.parts) as DatabaseDay["parts"],
    largest: JSON.parse(row.largest) as LargeAccount[],
  }));
  const latest = days[0] ?? null;
  const historyText = rows.results[0]?.history;
  const history = historyText ? (JSON.parse(historyText) as HistoryWatch) : null;
  const names = await people(db, [
    ...new Set([
      ...(latest?.largest ?? []).map((a) => a.userId),
      ...(history?.people ?? []).map((p) => p.userId),
    ]),
  ]);
  const nameOf = (id: string) => {
    const who = names.get(id);
    return who ? who.name || who.email : null;
  };
  return {
    bytes,
    limit: SERVICE_LIMITS.databaseBytes,
    forecast: databaseForecast(days, SERVICE_LIMITS.databaseBytes),
    measured: latest
      ? {
          day: latest.day,
          bytes: latest.bytes,
          parts: latest.parts,
          largest: latest.largest.map((a) => ({ ...a, name: nameOf(a.userId) })),
        }
      : null,
    history: history
      ? {
          ...history,
          people: history.people.map((p) => ({
            ...p,
            name: nameOf(p.userId),
            email: names.get(p.userId)?.email ?? null,
          })),
        }
      : null,
  };
}
