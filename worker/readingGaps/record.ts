import { sql } from "drizzle-orm";
import {
  gapDay,
  gapPattern,
  READING_GAP_DAYS,
  type GapList,
  type GapRecord,
  type ReadingGapGroup,
  type ReadingGapsView,
} from "../../shared/readingRecord";
import type { GapReason } from "../../shared/readingGaps";
import type { Database } from "../db/client";

// The record of what Fennl can't read (U28, owner's choice 7 of part 2; shared/readingRecord.ts).
// One row per wording, reason, list, release and day, counted up in one statement each (D1 has no
// interactive transactions). Nothing about who sent it is kept.

const DAY_MS = 24 * 60 * 60 * 1000;
/** At most this many ways of writing are listed in the admin console. */
export const GROUPS_SHOWN = 200;

/** Counts each wording once more for today. The pattern and the day are the server's own. */
export async function recordReadingGaps(
  db: Database,
  gaps: readonly GapRecord[],
  release: string,
  now = Date.now(),
): Promise<void> {
  const day = gapDay(now);
  const unique = new Map<string, GapRecord>();
  for (const g of gaps) {
    const wording = g.wording.replace(/\s+/gu, " ").trim();
    unique.set(`${g.list}\u0000${g.reason}\u0000${wording}`, { ...g, wording });
  }
  const d1 = db.$client;
  const statements = [...unique.values()].map((g) =>
    d1
      .prepare(
        `insert into reading_gap (day, wording, pattern, reason, list, release, count)
         values (?1, ?2, ?3, ?4, ?5, ?6, 1)
         on conflict (day, wording, reason, list, release) do update set count = count + 1`,
      )
      .bind(day, g.wording, gapPattern(g.wording), g.reason, g.list, release),
  );
  if (statements.length > 0) await d1.batch(statements);
}

/**
 * Removes the records whose day is over a year ago, and the "fixed" marks of ways of writing with
 * no records left, so no wording outlives the year. Returns how many records went.
 */
export async function removeOldReadingGaps(db: Database, now = Date.now()): Promise<number> {
  const before = gapDay(now - READING_GAP_DAYS * DAY_MS);
  const removed = await db.all<{ day: string }>(
    sql`delete from reading_gap where day < ${before} returning day`,
  );
  await db.run(
    sql`delete from reading_gap_fixed
        where pattern not in (select pattern from reading_gap)`,
  );
  return removed.length;
}

const split = (value: string | null): string[] => (value ? value.split(",").filter(Boolean) : []);

/**
 * The ways of writing seen since `fromDay` (null: the whole year kept), the most seen first, those
 * marked fixed and not back after it last.
 */
export async function readingGapsView(
  db: Database,
  fromDay: string | null,
): Promise<ReadingGapsView> {
  const from = fromDay ?? "0000-00-00";
  const top = sql`top as (
    select pattern, sum(count) as count from reading_gap
    where day >= ${from}
    group by pattern order by count desc, pattern limit ${GROUPS_SHOWN + 1})`;
  const [groups, examples, details, fixed] = await Promise.all([
    db.all<{ pattern: string; count: number }>(sql`with ${top} select pattern, count from top`),
    db.all<{ pattern: string; wording: string }>(sql`with ${top}, w as (
        select g.pattern, g.wording,
          row_number() over (partition by g.pattern order by sum(g.count) desc, g.wording) as n
        from reading_gap g join top on top.pattern = g.pattern
        where g.day >= ${from}
        group by g.pattern, g.wording)
      select pattern, wording from w where n <= 3 order by pattern, n`),
    db.all<{
      pattern: string;
      reasons: string | null;
      lists: string | null;
      releases: string | null;
      firstDay: string;
      lastDay: string;
    }>(sql`with ${top} select top.pattern as pattern,
        (select group_concat(distinct reason) from reading_gap g
          where g.pattern = top.pattern and g.day >= ${from}) as reasons,
        (select group_concat(distinct list) from reading_gap g
          where g.pattern = top.pattern and g.day >= ${from}) as lists,
        (select group_concat(release) from (
          select release from reading_gap g where g.pattern = top.pattern and g.day >= ${from}
          group by release order by max(day) desc limit 5)) as releases,
        (select min(day) from reading_gap g where g.pattern = top.pattern) as firstDay,
        (select max(day) from reading_gap g where g.pattern = top.pattern) as lastDay
      from top`),
    db.all<{ pattern: string; fixedAt: number; release: string; back: number }>(sql`with ${top}
      select f.pattern as pattern, f.fixed_at as fixedAt, f.release as release,
        exists (
          select 1 from reading_gap g
          where g.pattern = f.pattern
            and g.day > date(f.fixed_at / 1000, 'unixepoch')
            -- The release live when it was marked is the fix's own, never an old one, even when
            -- it sent the pattern on the day of the mark.
            and (g.release = f.release or g.release not in (
              select h.release from reading_gap h
              where h.pattern = f.pattern and h.day <= date(f.fixed_at / 1000, 'unixepoch')))
        ) as back
      from reading_gap_fixed f join top on top.pattern = f.pattern`),
  ]);
  const examplesOf = new Map<string, string[]>();
  for (const e of examples)
    examplesOf.set(e.pattern, [...(examplesOf.get(e.pattern) ?? []), e.wording]);
  const detailsOf = new Map(details.map((d) => [d.pattern, d]));
  const fixedOf = new Map(fixed.map((f) => [f.pattern, f]));
  const shown: ReadingGapGroup[] = groups.slice(0, GROUPS_SHOWN).map((g) => {
    const d = detailsOf.get(g.pattern);
    const f = fixedOf.get(g.pattern);
    return {
      pattern: g.pattern,
      examples: examplesOf.get(g.pattern) ?? [],
      reasons: split(d?.reasons ?? null) as GapReason[],
      lists: split(d?.lists ?? null) as GapList[],
      count: Number(g.count),
      releases: split(d?.releases ?? null),
      firstDay: d?.firstDay ?? "",
      lastDay: d?.lastDay ?? "",
      fixed: f ? { at: new Date(Number(f.fixedAt)).toISOString(), release: f.release } : null,
      backAfterFix: !!f && Number(f.back) === 1,
    };
  });
  const settled = (g: ReadingGapGroup) => (g.fixed && !g.backAfterFix ? 1 : 0);
  // Stable: within each part the most seen stay first.
  shown.sort((a, b) => settled(a) - settled(b));
  return { groups: shown, more: groups.length > GROUPS_SHOWN };
}

/** Whether any record of this way of writing is kept. */
export async function patternKept(db: Database, pattern: string): Promise<boolean> {
  const rows = await db.all<{ one: number }>(
    sql`select 1 as one from reading_gap where pattern = ${pattern} limit 1`,
  );
  return rows.length > 0;
}
