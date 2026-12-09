import { SERVICE_LIMITS, storageCents, type ServiceStatus } from "../../shared/problems";
import { aiSettings } from "../ai/config";
import { fennlMonthCost } from "../ai/usage";
import type { Database } from "../db/client";
import { readText, writeText } from "../settings/settings";
import { recordProblem } from "./record";

// The services Fennl runs on (H4), for the top of Records › Problems and the hourly job's
// warnings: the site check, the database's size, emails sent against Resend's free plan, photo and
// backup storage, and the AI's cost this month.

/** The database's size in bytes, as D1 reports it after a query (null where it doesn't). */
export async function databaseBytes(db: Database): Promise<number | null> {
  const result = await db.$client.prepare("select 1").run();
  const size = (result.meta as { size_after?: number }).size_after;
  return typeof size === "number" ? size : null;
}

/** Account emails sent today and this month (UTC), from the email records (kept 90 days). */
export async function emailsSent(db: Database, now = Date.now()) {
  const d = new Date(now);
  const today = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const month = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const row = await db.$client
    .prepare(
      `select coalesce(sum(case when sent_at >= ?1 then 1 else 0 end), 0) as today,
         count(*) as month
       from email_message where sent_at >= ?2 and status not in ('failed', 'withheld')`,
    )
    .bind(today, month)
    .first<{ today: number; month: number }>();
  return { today: row?.today ?? 0, month: row?.month ?? 0 };
}

async function storageBytes(db: Database): Promise<number> {
  const row = await db.$client
    .prepare(
      `select
         (select coalesce(sum(bytes + coalesce(thumb_bytes, 0)), 0) from image
           where purged_at is null) +
         (select coalesce(sum(bytes), 0) from account_backup) as bytes`,
    )
    .first<{ bytes: number }>();
  return row?.bytes ?? 0;
}

export async function serviceStatus(db: Database, now = Date.now()): Promise<ServiceStatus> {
  const [checked, bytes, emails, storage, cost, settings] = await Promise.all([
    readText(db, "site_checked_at"),
    databaseBytes(db),
    emailsSent(db, now),
    storageBytes(db),
    fennlMonthCost(db, new Date(now)),
    aiSettings(db, () => true),
  ]);
  return {
    site: { checkedAt: checked ? new Date(Number(checked)).toISOString() : null },
    database: { bytes, limit: SERVICE_LIMITS.databaseBytes },
    emails: {
      ...emails,
      perDay: SERVICE_LIMITS.emailsPerDay,
      perMonth: SERVICE_LIMITS.emailsPerMonth,
    },
    storage: { bytes: storage, costCents: storageCents(storage) },
    ai: {
      costMicroUsd: cost,
      alertMicroUsd: settings.alertCents * 10_000,
      pauseMicroUsd: settings.pauseCents * 10_000,
    },
  };
}

/** The site check (from GitHub, every 15 minutes) reached the server: noted at most every 5. */
export async function noteSiteCheck(db: Database, now = Date.now()) {
  const last = Number((await readText(db, "site_checked_at")) ?? 0);
  if (now - last < 5 * 60 * 1000) return;
  await writeText(db, "site_checked_at", String(now), null);
}

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

/** The hourly job's warnings: the database near its ceiling, emails near the plan's. */
export async function checkServiceLimits(db: Database, now = Date.now()) {
  const bytes = await databaseBytes(db);
  if (bytes !== null && bytes >= SERVICE_LIMITS.databaseWarnBytes) {
    await recordProblem(
      db,
      {
        source: "limits",
        key: "limits-database",
        title: `The database is at ${gb(bytes)} of ${gb(SERVICE_LIMITS.databaseBytes)}`,
        place: "Cloudflare D1",
      },
      now,
    );
  }
  const emails = await emailsSent(db, now);
  const day = new Date(now).toISOString().slice(0, 10);
  if (emails.today >= SERVICE_LIMITS.emailsPerDay * SERVICE_LIMITS.warnShare) {
    await recordProblem(
      db,
      {
        source: "limits",
        // One a day: tomorrow's is a new warning.
        key: `limits-emails-day-${day}`,
        title: `${emails.today} emails sent today, of the ${SERVICE_LIMITS.emailsPerDay} Resend’s free plan allows`,
        place: "Resend",
      },
      now,
    );
  }
  if (emails.month >= SERVICE_LIMITS.emailsPerMonth * SERVICE_LIMITS.warnShare) {
    await recordProblem(
      db,
      {
        source: "limits",
        key: `limits-emails-month-${day.slice(0, 7)}`,
        title: `${emails.month} emails sent this month, of the ${SERVICE_LIMITS.emailsPerMonth} Resend’s free plan allows`,
        place: "Resend",
      },
      now,
    );
  }
  return { bytes, emails };
}
