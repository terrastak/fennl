import {
  deviceKind,
  FEATURES,
  RECIPE_WAYS,
  wayOf,
  type Feature,
  type FeatureReport,
  type UsagePage,
} from "../../shared/usage";
import type { Database } from "../db/client";
import { manyHouseholdsEntitlements } from "../entitlements/entitlements";

// Usage (H4): totals for Records › Usage, never who. "Using Fennl" is a device of the person's
// last seen in the period (each app start, and each fetch of changes at most every 10 minutes;
// worker/sync/routes.ts); admins' own accounts aren't counted. Each day's people are saved once
// the day is over (the hourly job), for the chart; everything else is worked out when the page
// opens.

const DAY = 24 * 60 * 60 * 1000;
const dayText = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const startOfDay = (ms: number) => ms - (ms % DAY);

/** People who used Fennl from `since` (and before `until`). */
async function peopleBetween(db: Database, since: number, until = Number.MAX_SAFE_INTEGER) {
  const row = await db.$client
    .prepare(
      `select count(distinct d.user_id) as n from device d join user u on u.id = d.user_id
       where d.last_seen_at >= ?1 and d.last_seen_at < ?2 and coalesce(u.role, 'user') != 'admin'`,
    )
    .bind(since, until)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * Yesterday's totals, once the day is over (the hourly job's first run after midnight UTC).
 * People "that day" are those last seen since it started (a few also seen after midnight count
 * for both days).
 */
export async function saveUsageDay(db: Database, now = Date.now()) {
  const end = startOfDay(now);
  const start = end - DAY;
  const day = dayText(start);
  const done = await db.$client.prepare(`select 1 from usage_day where day = ?1`).bind(day).first();
  if (done) return false;
  const [people, week, month] = await Promise.all([
    peopleBetween(db, start),
    peopleBetween(db, end - 7 * DAY),
    peopleBetween(db, end - 30 * DAY),
  ]);
  await db.$client
    .prepare(
      `insert or ignore into usage_day (day, people, week, month, created_at)
       values (?1, ?2, ?3, ?4, ?5)`,
    )
    .bind(day, people, week, month, now)
    .run();
  return true;
}

/** Counts the app's report of features used (POST /api/usage/features). */
export async function countFeatures(db: Database, report: FeatureReport, now = Date.now()) {
  const day = dayText(now);
  const statements = Object.entries(report.counts).map(([feature, n]) =>
    db.$client
      .prepare(
        `insert into usage_feature (day, feature, count) values (?1, ?2, ?3)
         on conflict (day, feature) do update set count = count + ?3`,
      )
      .bind(day, feature, n),
  );
  if (statements.length > 0) await db.$client.batch(statements);
}

async function one<T>(db: Database, sql: string, ...params: unknown[]): Promise<T | null> {
  return db.$client
    .prepare(sql)
    .bind(...params)
    .first<T>();
}

export async function usagePage(db: Database, days: number, now = Date.now()): Promise<UsagePage> {
  const since = now - days * DAY;
  const today = startOfDay(now);
  const notAdmin = `coalesce(u.role, 'user') != 'admin'`;
  const [
    todayPeople,
    week,
    month,
    accounts,
    newAccounts,
    comingBack,
    daily,
    added,
    failed,
    ai,
    features,
    families,
    totals,
    devices,
    personal,
  ] = await Promise.all([
    peopleBetween(db, today),
    peopleBetween(db, now - 7 * DAY),
    peopleBetween(db, now - 30 * DAY),
    one<{ n: number }>(db, `select count(*) as n from user u where ${notAdmin}`),
    one<{ n: number; code: number }>(
      db,
      `select count(*) as n, coalesce(sum(case when exists (
           select 1 from premium_grant g where g.user_id = u.id) then 1 else 0 end), 0) as code
       from user u where u.created_at >= ?1 and ${notAdmin}`,
      since,
    ),
    one<{ signed: number; back: number }>(
      db,
      `select count(*) as signed, coalesce(sum(case when exists (
           select 1 from device d where d.user_id = u.id and d.last_seen_at >= ?3) then 1 else 0 end), 0) as back
       from user u where u.created_at >= ?1 and u.created_at < ?2 and ${notAdmin}`,
      now - 14 * DAY,
      now - 7 * DAY,
      now - 7 * DAY,
    ),
    db.$client
      .prepare(`select day, people from usage_day where day >= ?1 order by day`)
      .bind(dayText(since))
      .all<{ day: string; people: number }>(),
    db.$client
      .prepare(
        `select json_extract(import, '$.source') as source, count(*) as n from recipe
         where created_at >= ?1 group by source`,
      )
      .bind(since)
      .all<{ source: string | null; n: number }>(),
    one<{ n: number }>(
      db,
      `select count(*) as n from account_event where kind = 'import_failed' and created_at >= ?1`,
      since,
    ),
    one<{ n: number; cost: number }>(
      db,
      `select coalesce(sum(counts_as_import), 0) as n, coalesce(sum(cost_micro_usd), 0) as cost
       from ai_usage where created_at >= ?1`,
      since,
    ),
    db.$client
      .prepare(
        `select feature, sum(count) as n from usage_feature where day >= ?1 group by feature`,
      )
      .bind(dayText(since))
      .all<{ feature: Feature; n: number }>(),
    one<{ families: number; people: number }>(
      db,
      `select count(*) as families, coalesce((select count(*) from member m
           where m.organization_id in (select household_id from family)), 0) as people
       from family`,
    ),
    one<{ recipes: number; photos: number; bytes: number }>(
      db,
      `select (select count(*) from recipe where deleted_at is null) as recipes,
         (select count(*) from image where purged_at is null and deleted_at is null) as photos,
         (select coalesce(sum(bytes + coalesce(thumb_bytes, 0)), 0) from image
           where purged_at is null) + (select coalesce(sum(bytes), 0) from account_backup) as bytes`,
    ),
    db.$client
      .prepare(`select label from device where revoked_at is null and last_seen_at >= ?1`)
      .bind(now - 30 * DAY)
      .all<{ label: string }>(),
    db.$client
      .prepare(
        `select m.organization_id as household from member m join user u on u.id = m.user_id
         where ${notAdmin} and m.organization_id not in (select household_id from family)
           and u.id not in (select m2.user_id from member m2
             where m2.organization_id in (select household_id from family))`,
      )
      .all<{ household: string }>(),
  ]);

  // Free and Premium among those not in a family, by their own household's plan.
  const plans = await manyHouseholdsEntitlements(
    db,
    personal.results.map((r) => r.household),
    new Date(now),
  );
  let free = 0;
  let premium = 0;
  for (const r of personal.results) {
    if ((plans.get(r.household)?.plan.tier ?? "free") === "free") free += 1;
    else premium += 1;
  }

  const byWay = new Map<string, number>();
  for (const r of added.results) {
    const way = wayOf(r.source);
    byWay.set(way, (byWay.get(way) ?? 0) + r.n);
  }
  const kinds = { phone: 0, computer: 0, tablet: 0 };
  for (const d of devices.results) kinds[deviceKind(d.label)] += 1;
  const used = new Map(features.results.map((f) => [f.feature, f.n]));

  return {
    days,
    people: { today: todayPeople, week, month, accounts: accounts?.n ?? 0 },
    newAccounts: { count: newAccounts?.n ?? 0, withCode: newAccounts?.code ?? 0 },
    comingBack: { signedUp: comingBack?.signed ?? 0, cameBack: comingBack?.back ?? 0 },
    daily: daily.results,
    recipesAdded: RECIPE_WAYS.map((w) => ({ way: w.way, count: byWay.get(w.way) ?? 0 })),
    importsFailed: failed?.n ?? 0,
    ai: { imports: ai?.n ?? 0, costMicroUsd: ai?.cost ?? 0 },
    features: FEATURES.map((feature) => ({ feature, count: used.get(feature) ?? 0 })),
    plans: {
      free,
      individual: premium,
      families: families?.families ?? 0,
      familyPeople: families?.people ?? 0,
    },
    totals: {
      recipes: totals?.recipes ?? 0,
      photos: totals?.photos ?? 0,
      storageBytes: totals?.bytes ?? 0,
    },
    devices: kinds,
  };
}
