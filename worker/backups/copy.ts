import { BACKUP_RULES, keptCopies, nightStart } from "../../shared/backups";
import { SUSPENDED_USERS } from "../account/suspension";
import type { Database } from "../db/client";

// Nightly copies (H3, owner's choices 2026-12-09). Each person's synced records, as they are in
// the database, are written as gzipped lines of JSON to the BACKUPS bucket: a first line naming
// the account, one line per record ({"t": table, "r": row}), and a last line with how many records
// of each table it holds, so a copy cut short is never taken for whole. Photo files aren't copied:
// they stay in the photos bucket (R2 keeps its own copies), and a removed photo waits 7 days
// before its file is deleted. A copy is read back right after it's written.
//
// A copy is taken only on a night the account changed (its newest server_seq or its number of
// records differ from the last copy's), so storage grows with what people change, not with time.
// Copies past keeping (keptCopies) and those of accounts that are gone are removed by the job.
//
// A copy is built and read whole in memory: fine for libraries of the size people have (the
// owner's 850 recipes are a few MB), not for one near the 100 MB text limit.

/** The tables copied, in the order they're restored (categories and recipes before their links). */
export const BACKUP_TABLES = [
  { name: "category", owner: "owner_user_id", key: ["id"] },
  { name: "recipe", owner: "owner_user_id", key: ["id"] },
  { name: "recipe_category", owner: "owner_user_id", key: ["recipe_id", "category_id"] },
  { name: "recipe_opinion", owner: "owner_user_id", key: ["recipe_id", "user_id"] },
  { name: "recipe_made", owner: "owner_user_id", key: ["id"] },
  { name: "recipe_note", owner: "owner_user_id", key: ["id"] },
  { name: "recipe_photo", owner: "owner_user_id", key: ["id"] },
  // A person's drafts, of their own recipes and of family members' (shared/drafts.ts).
  { name: "recipe_draft", owner: "user_id", key: ["user_id", "recipe_id"] },
] as const;

export type BackupTableName = (typeof BACKUP_TABLES)[number]["name"];
export type BackupTable = (typeof BACKUP_TABLES)[number];
export type Row = Record<string, unknown>;
export type Tables = Record<BackupTableName, Row[]>;

export interface BackupData {
  userId: string;
  takenAt: number;
  fingerprint: string;
  tables: Tables;
}

const FORMAT = 1;
/** Records read from the database at a time. */
const PAGE = 200;
const DAY = 24 * 60 * 60 * 1000;

export function emptyTables(): Tables {
  return Object.fromEntries(BACKUP_TABLES.map((t) => [t.name, []])) as unknown as Tables;
}

/** Every record of the person's in one table, a page at a time. */
async function* rowsOf(d1: D1Database, table: BackupTable, userId: string) {
  let after = 0;
  for (;;) {
    const { results } = await d1
      .prepare(
        `select rowid as _rowid, * from ${table.name}
          where ${table.owner} = ?1 and rowid > ?2 order by rowid limit ${PAGE}`,
      )
      .bind(userId, after)
      .all<Row>();
    for (const row of results) {
      after = row._rowid as number;
      delete row._rowid;
      yield row;
    }
    if (results.length < PAGE) return;
  }
}

/** The person's records as they are now. */
export async function currentTables(db: Database, userId: string): Promise<Tables> {
  const tables = emptyTables();
  for (const table of BACKUP_TABLES) {
    for await (const row of rowsOf(db.$client, table, userId)) tables[table.name].push(row);
  }
  return tables;
}

/** The account's newest change and number of records: a new copy is only taken when it differs. */
export async function fingerprintOf(db: Database, userId: string): Promise<string> {
  // One row of scalar subqueries (D1 allows only a few terms in a compound select).
  const columns = BACKUP_TABLES.flatMap((t, i) => [
    `(select coalesce(max(server_seq), 0) from ${t.name} where ${t.owner} = ?1) as s${i}`,
    `(select count(*) from ${t.name} where ${t.owner} = ?1) as n${i}`,
  ]).join(", ");
  const row =
    (await db.$client.prepare(`select ${columns}`).bind(userId).first<Record<string, number>>()) ??
    {};
  let seqs = 0;
  let records = 0;
  BACKUP_TABLES.forEach((_, i) => {
    seqs = Math.max(seqs, row[`s${i}`] ?? 0);
    records += row[`n${i}`] ?? 0;
  });
  return `${seqs}:${records}`;
}

/** How many records a fingerprint counts. */
export function recordsIn(fingerprint: string): number {
  return Number(fingerprint.split(":")[1] ?? 0);
}

function keyFor(userId: string, takenAt: number) {
  return `${userId}/${takenAt}.ndjson.gz`;
}

/** Writes the person's copy to the bucket, reads it back, and records it. */
export async function takeBackup(
  db: Database,
  bucket: R2Bucket,
  userId: string,
  now: number,
  fingerprint?: string,
): Promise<{ id: string; bytes: number; counts: Record<string, number> }> {
  const print = fingerprint ?? (await fingerprintOf(db, userId));
  const gzip = new CompressionStream("gzip");
  const writer = gzip.writable.getWriter();
  const chunks: Uint8Array[] = [];
  const collected = (async () => {
    const reader = gzip.readable.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      chunks.push(value);
    }
  })();
  const encoder = new TextEncoder();
  const line = (value: unknown) => writer.write(encoder.encode(`${JSON.stringify(value)}\n`));
  await line({ fennlBackup: FORMAT, userId, takenAt: now, fingerprint: print });
  const counts: Record<string, number> = {};
  for (const table of BACKUP_TABLES) {
    counts[table.name] = 0;
    for await (const row of rowsOf(db.$client, table, userId)) {
      await line({ t: table.name, r: row });
      counts[table.name] = (counts[table.name] ?? 0) + 1;
    }
  }
  await line({ end: true, counts });
  await writer.close();
  await collected;

  const key = keyFor(userId, now);
  const body = new Blob(chunks);
  await bucket.put(key, body, { httpMetadata: { contentType: "application/gzip" } });
  // Read back before it counts: a copy that doesn't read back whole is removed and the job fails.
  try {
    const back = await readBackup(bucket, key);
    if (!back || back.userId !== userId || back.fingerprint !== print) {
      throw new Error("the copy read back isn't the one written");
    }
  } catch (error) {
    await bucket.delete(key);
    throw error;
  }
  const id = crypto.randomUUID();
  await db.$client
    .prepare(
      `insert into account_backup (id, user_id, taken_at, r2_key, bytes, fingerprint, counts,
        verified_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    )
    .bind(id, userId, now, key, body.size, print, JSON.stringify(counts), Date.now())
    .run();
  return { id, bytes: body.size, counts };
}

/** A copy read back whole, or null when it isn't stored; throws when it's damaged or cut short. */
export async function readBackup(bucket: R2Bucket, key: string): Promise<BackupData | null> {
  const object = await bucket.get(key);
  if (!object) return null;
  const text = await new Response(object.body.pipeThrough(new DecompressionStream("gzip"))).text();
  const lines = text.split("\n").filter((l) => l.length > 0);
  const head = JSON.parse(lines[0] ?? "null") as {
    fennlBackup?: number;
    userId?: string;
    takenAt?: number;
    fingerprint?: string;
  } | null;
  if (head?.fennlBackup !== FORMAT || typeof head.userId !== "string") {
    throw new Error("not a Fennl backup");
  }
  const tables = emptyTables();
  let ended: Record<string, number> | null = null;
  for (const raw of lines.slice(1)) {
    const value = JSON.parse(raw) as { t?: string; r?: Row; end?: boolean; counts?: never };
    if (value.end) {
      ended = value.counts ?? {};
      continue;
    }
    if (ended) throw new Error("records after the end");
    const rows = tables[value.t as BackupTableName];
    if (!rows || !value.r) throw new Error(`a record of an unknown kind (${value.t})`);
    rows.push(value.r);
  }
  if (!ended) throw new Error("the copy is cut short");
  for (const table of BACKUP_TABLES) {
    if ((ended[table.name] ?? 0) !== tables[table.name].length) {
      throw new Error(
        `${table.name}: ${tables[table.name].length} records, not ${ended[table.name]}`,
      );
    }
  }
  return {
    userId: head.userId,
    takenAt: head.takenAt ?? 0,
    fingerprint: head.fingerprint ?? "",
    tables,
  };
}

interface CopyRow {
  id: string;
  taken_at: number;
  r2_key: string;
  fingerprint: string;
}

async function copiesOf(db: Database, userId: string): Promise<CopyRow[]> {
  const { results } = await db.$client
    .prepare(
      `select id, taken_at, r2_key, fingerprint from account_backup where user_id = ?1
        order by taken_at`,
    )
    .bind(userId)
    .all<CopyRow>();
  return results;
}

async function removeCopies(db: Database, bucket: R2Bucket, copies: CopyRow[]) {
  for (let i = 0; i < copies.length; i += 90) {
    const some = copies.slice(i, i + 90);
    await bucket.delete(some.map((c) => c.r2_key));
    await db.$client
      .prepare(`delete from account_backup where id in (${some.map((_, k) => `?${k + 1}`)})`)
      .bind(...some.map((c) => c.id))
      .run();
  }
}

/** Removes copies past keeping (keptCopies). */
async function pruneCopies(db: Database, bucket: R2Bucket, copies: CopyRow[], now: number) {
  const keep = keptCopies(
    copies.map((c) => c.taken_at),
    now,
  );
  const gone = copies.filter((c) => !keep.has(c.taken_at));
  if (gone.length > 0) await removeCopies(db, bucket, gone);
  return gone.length;
}

/**
 * Removes every copy of a person's (account deletion, H2, must call this; the hourly job also
 * removes the copies of accounts that are gone).
 */
export async function deleteBackupsOf(db: Database, bucket: R2Bucket, userId: string) {
  await removeCopies(db, bucket, await copiesOf(db, userId));
}

/** The copies of accounts no longer here. Returns how many accounts' copies were removed. */
export async function removeBackupsOfGoneAccounts(db: Database, bucket: R2Bucket) {
  const { results } = await db.$client
    .prepare(
      `select distinct user_id from account_backup
        where user_id not in (select id from user) limit 50`,
    )
    .all<{ user_id: string }>();
  for (const { user_id } of results) await deleteBackupsOf(db, bucket, user_id);
  return results.length;
}

/** How tonight's copies are going, kept in app_setting "backup_last_night". */
export interface NightState {
  /** When the night started (nightStart). */
  night: number;
  /** The last account done, in id order; the next run carries on after it. */
  after: string;
  done: boolean;
  copied: number;
  unchanged: number;
  failed: number;
  /** Accounts not reached yet when the latest run ran out of time. */
  waiting: number;
  emailed: boolean;
}

/**
 * Tonight's copies, from the hourly job: carries on through accounts in id order until done or
 * `budgetMs` has passed, then leaves the rest for the next hour. Returns the night's state.
 */
export async function nightlyBackups(
  db: Database,
  bucket: R2Bucket,
  state: NightState | null,
  now = Date.now(),
  budgetMs = 60_000,
  clock: () => number = Date.now,
): Promise<NightState> {
  const night = nightStart(now);
  const s: NightState =
    state && state.night === night
      ? { ...state }
      : {
          night,
          after: "",
          done: false,
          copied: 0,
          unchanged: 0,
          failed: 0,
          waiting: 0,
          emailed: false,
        };
  if (s.done) return s;
  const stopAt = clock() + budgetMs;
  for (;;) {
    const { results } = await db.$client
      .prepare(`select id from user where id > ?1 order by id limit 50`)
      .bind(s.after)
      .all<{ id: string }>();
    if (results.length === 0) {
      s.done = true;
      s.waiting = 0;
      return s;
    }
    // A suspended person's copies are all kept, as the record (worker/account/suspension.ts).
    const suspended = new Set(
      (
        await db.$client
          .prepare(`select id from user where id in ${SUSPENDED_USERS}`)
          .all<{ id: string }>()
      ).results.map((r) => r.id),
    );
    for (const { id } of results) {
      if (clock() >= stopAt) {
        const left = await db.$client
          .prepare(`select count(*) as n from user where id > ?1`)
          .bind(s.after)
          .first<{ n: number }>();
        s.waiting = left?.n ?? 0;
        return s;
      }
      try {
        const copies = await copiesOf(db, id);
        const print = await fingerprintOf(db, id);
        const newest = copies[copies.length - 1];
        if (newest?.fingerprint === print || (!newest && recordsIn(print) === 0)) {
          s.unchanged += newest ? 1 : 0;
        } else {
          await takeBackup(db, bucket, id, now, print);
          s.copied += 1;
        }
        if (copies.length > 0 && !suspended.has(id)) {
          await pruneCopies(db, bucket, await copiesOf(db, id), now);
        }
      } catch (error) {
        s.failed += 1;
        console.error(`Backup of account ${id} failed`, error);
      }
      s.after = id;
    }
  }
}

/** The copies of an account, newest first, for the account page. */
export async function listCopies(db: Database, userId: string, now = Date.now()) {
  const { results } = await db.$client
    .prepare(
      `select id, taken_at, bytes, counts from account_backup where user_id = ?1
        order by taken_at desc`,
    )
    .bind(userId)
    .all<{ id: string; taken_at: number; bytes: number; counts: string }>();
  return results.map((r) => ({
    id: r.id,
    takenAt: new Date(r.taken_at).toISOString(),
    monthly: r.taken_at <= now - BACKUP_RULES.days * DAY,
    recipes: (JSON.parse(r.counts) as Record<string, number>).recipe ?? 0,
    bytes: r.bytes,
  }));
}

export async function findCopy(db: Database, userId: string, id: string) {
  return db.$client
    .prepare(`select id, taken_at, r2_key from account_backup where id = ?1 and user_id = ?2`)
    .bind(id, userId)
    .first<{ id: string; taken_at: number; r2_key: string }>();
}
