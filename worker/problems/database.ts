import {
  databaseForecast,
  partOf,
  type DatabaseDay,
  type DatabasePart,
  type LargeAccount,
} from "../../shared/databaseSize";
import { SERVICE_LIMITS, type DatabaseStatus } from "../../shared/problems";
import type { Database } from "../db/client";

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

/** Today's measure, once a day (the hourly job); false when today's is already kept. */
export async function saveDatabaseDay(db: Database, now = Date.now()): Promise<boolean> {
  const day = dayText(now);
  const done = await db.$client
    .prepare(`select 1 from database_day where day = ?1`)
    .bind(day)
    .first();
  if (done) return false;
  const [bytes, parts, largest] = await Promise.all([
    databaseBytes(db),
    measureParts(db),
    largestAccounts(db),
  ]);
  if (bytes === null) return false;
  await db.$client
    .prepare(
      `insert or ignore into database_day (day, bytes, parts, largest, created_at)
       values (?1, ?2, ?3, ?4, ?5)`,
    )
    .bind(day, bytes, JSON.stringify(parts), JSON.stringify(largest), now)
    .run();
  return true;
}

/** What Records › Problems shows about the database: now, its growth, parts and largest. */
export async function databaseStatus(db: Database, now = Date.now()): Promise<DatabaseStatus> {
  const [bytes, rows] = await Promise.all([
    databaseBytes(db),
    db.$client
      .prepare(
        `select day, bytes, parts, largest from database_day where day >= ?1 order by day desc`,
      )
      .bind(dayText(now - 31 * DAY))
      .all<{ day: string; bytes: number; parts: string; largest: string }>(),
  ]);
  const days: DatabaseDay[] = rows.results.map((row) => ({
    day: row.day,
    bytes: row.bytes,
    parts: JSON.parse(row.parts) as DatabaseDay["parts"],
    largest: JSON.parse(row.largest) as LargeAccount[],
  }));
  const latest = days[0] ?? null;
  const names = new Map<string, string>();
  if (latest && latest.largest.length > 0) {
    const ids = latest.largest.map((a) => a.userId);
    const found = await db.$client
      .prepare(
        `select id, name, email from user where id in (${ids.map((_, i) => `?${i + 1}`).join(", ")})`,
      )
      .bind(...ids)
      .all<{ id: string; name: string; email: string }>();
    for (const row of found.results) names.set(row.id, row.name || row.email);
  }
  return {
    bytes,
    limit: SERVICE_LIMITS.databaseBytes,
    forecast: databaseForecast(days, SERVICE_LIMITS.databaseBytes),
    measured: latest
      ? {
          day: latest.day,
          bytes: latest.bytes,
          parts: latest.parts,
          largest: latest.largest.map((a) => ({ ...a, name: names.get(a.userId) ?? null })),
        }
      : null,
  };
}
