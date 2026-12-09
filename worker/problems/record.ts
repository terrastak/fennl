import {
  EMAIL_WHEN_NEW,
  PROBLEM_RULES,
  SOURCE_WORDS,
  type ProblemSource,
} from "../../shared/problems";
import type { Database } from "../db/client";
import { createEmailSender } from "../email/email";
import { ownerNoticeEmail } from "../email/templates";
import { withinRateLimit } from "../rateLimit";

// Recording a problem (H4): one statement counts it against its kind and says what it was before,
// from which Fennl decides whether the owner is emailed (new, back after a quiet day, a burst, or
// housekeeping still failing a day later). The email itself goes from sendDueProblemEmails, at
// once where the caller can wait for it in the background, and from the hourly job for the rest.

export interface ProblemInput {
  source: ProblemSource;
  title: string;
  place?: string | null;
  release?: string | null;
  detail?: string | null;
  userId?: string | null;
  /** A fixed kind instead of one worked out from source, title and place. */
  key?: string;
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

async function fingerprintOf(input: ProblemInput): Promise<string> {
  if (input.key) return input.key.slice(0, 120);
  const bytes = new TextEncoder().encode(`${input.source}|${input.title}|${input.place ?? ""}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const cut = (text: string | null | undefined, max: number) => (text ? text.slice(0, max) : null);

/** Which email, if any, this occurrence calls for. */
export function emailReason(
  source: ProblemSource,
  row: { count: number; openedAt: number; hourCount: number; emailedAt: number | null },
  now: number,
): "new" | "back" | "burst" | "still" | null {
  const onNew = EMAIL_WHEN_NEW.has(source);
  if (onNew && row.count === 1) return "new";
  if (onNew && row.openedAt === now) return "back";
  if (row.hourCount === PROBLEM_RULES.burstPerHour) return "burst";
  if (
    source === "housekeeping" &&
    row.emailedAt !== null &&
    row.emailedAt <= now - PROBLEM_RULES.againAfterMs
  ) {
    return "still";
  }
  return null;
}

/** Counts one occurrence of a problem. Never throws: a problem recording a problem is logged. */
export async function recordProblem(db: Database, input: ProblemInput, now = Date.now()) {
  try {
    const fingerprint = await fingerprintOf(input);
    const row = await db.$client
      .prepare(
        `insert into problem (fingerprint, source, title, place, release, detail, first_seen_at,
          last_seen_at, count, hour_start, hour_count, opened_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, 1, ?7, 1, ?7)
         on conflict (fingerprint) do update set
           title = excluded.title,
           place = excluded.place,
           detail = coalesce(excluded.detail, problem.detail),
           count = problem.count + 1,
           hour_count = case when problem.hour_start <= ?7 - ?8 then 1 else problem.hour_count + 1 end,
           hour_start = case when problem.hour_start <= ?7 - ?8 then ?7 else problem.hour_start end,
           opened_at = case when problem.fixed_at is not null or problem.last_seen_at <= ?7 - ?9
             then ?7 else problem.opened_at end,
           fixed_at = null,
           fixed_by = null,
           last_seen_at = ?7
         returning count, opened_at, hour_count, emailed_at`,
      )
      .bind(
        fingerprint,
        input.source,
        cut(input.title, PROBLEM_RULES.titleChars) ?? "A problem",
        cut(input.place, PROBLEM_RULES.placeChars),
        cut(input.release, 40),
        cut(input.detail, PROBLEM_RULES.detailChars),
        now,
        HOUR,
        PROBLEM_RULES.quietMs,
      )
      .first<{ count: number; opened_at: number; hour_count: number; emailed_at: number | null }>();
    if (!row) return;
    const reason = emailReason(
      input.source,
      {
        count: row.count,
        openedAt: row.opened_at,
        hourCount: row.hour_count,
        emailedAt: row.emailed_at,
      },
      now,
    );
    const d1 = db.$client;
    const day = new Date(now).toISOString().slice(0, 10);
    const statements = [
      d1
        .prepare(
          `insert into problem_day (fingerprint, day, count) values (?1, ?2, 1)
           on conflict (fingerprint, day) do update set count = count + 1`,
        )
        .bind(fingerprint, day),
    ];
    if (input.userId) {
      statements.push(
        d1
          .prepare(
            `insert into problem_person (fingerprint, user_id, last_seen_at) values (?1, ?2, ?3)
             on conflict (fingerprint, user_id) do update set last_seen_at = ?3`,
          )
          .bind(fingerprint, input.userId, now),
        d1
          .prepare(
            `delete from problem_person where fingerprint = ?1 and user_id not in (
               select user_id from problem_person where fingerprint = ?1
               order by last_seen_at desc limit ${PROBLEM_RULES.peopleKept})`,
          )
          .bind(fingerprint),
      );
    }
    if (reason) {
      statements.push(
        d1
          .prepare(`update problem set email_due = ?2 where fingerprint = ?1`)
          .bind(fingerprint, reason),
      );
    }
    await d1.batch(statements);
  } catch (error) {
    console.error("Couldn't record a problem", error);
  }
}

interface DueRow {
  fingerprint: string;
  source: ProblemSource;
  title: string;
  place: string | null;
  release: string | null;
  first_seen_at: number;
  count: number;
  hour_count: number;
  email_due: "new" | "back" | "burst" | "still";
  people: number;
}

const time = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    timeZone: "America/New_York",
    dateStyle: "medium",
    timeStyle: "short",
  });

/** The owner's email about one problem. */
export function problemEmail(row: DueRow) {
  const where = `${SOURCE_WORDS[row.source]}${row.place ? `, ${row.place}` : ""}`;
  const subject =
    row.email_due === "new"
      ? `Fennl: a new problem, “${row.title}”`
      : row.email_due === "back"
        ? `Fennl: a problem is back, “${row.title}”`
        : row.email_due === "burst"
          ? `Fennl: “${row.title}”, ${PROBLEM_RULES.burstPerHour} times in an hour`
          : `Fennl: still failing, “${row.title}”`;
  const lines = [
    row.email_due === "new"
      ? `It first happened ${time(row.first_seen_at)} (New York time), in ${where}.`
      : row.email_due === "back"
        ? `It happened again after a quiet day, or after being marked fixed, in ${where}.`
        : row.email_due === "burst"
          ? `It happened ${row.hour_count} times in the last hour, in ${where}.`
          : `It's still failing a day later, in ${where}.`,
    `So far: ${row.count} time${row.count === 1 ? "" : "s"}${row.people > 0 ? `, for ${row.people} ${row.people === 1 ? "person" : "people"}` : ""}.${row.release ? ` First seen on release ${row.release}.` : ""}`,
    "The details are in the admin console under Records › Problems.",
    "You won’t be emailed about it again unless it comes back after a quiet day, or happens 20 times in an hour.",
  ];
  return { subject, lines };
}

/** Sends the emails waiting (at most PROBLEM_RULES.emailsPerDay a day). */
export async function sendDueProblemEmails(db: Database, env: Env, now = Date.now()) {
  const { results } = await db.$client
    .prepare(
      `select p.fingerprint, p.source, p.title, p.place, p.release, p.first_seen_at, p.count,
         p.hour_count, p.email_due,
         (select count(*) from problem_person pp where pp.fingerprint = p.fingerprint) as people
       from problem p where p.email_due is not null order by p.last_seen_at limit 10`,
    )
    .all<DueRow>();
  for (const row of results) {
    // Marked first, so two runs at once never send it twice.
    const claimed = await db.$client
      .prepare(
        `update problem set email_due = null, emailed_at = ?3
         where fingerprint = ?1 and email_due = ?2 returning fingerprint`,
      )
      .bind(row.fingerprint, row.email_due, now)
      .first();
    if (!claimed || !env.ADMIN_ALERT_EMAIL) continue;
    if (
      !(await withinRateLimit(
        db,
        "problem-emails",
        { max: PROBLEM_RULES.emailsPerDay, windowMs: DAY },
        now,
      ))
    ) {
      continue;
    }
    const { subject, lines } = problemEmail(row);
    try {
      await createEmailSender(env)({
        ...ownerNoticeEmail(env.ADMIN_ALERT_EMAIL, subject, lines),
        kind: "owner_notice",
        userId: null,
      });
    } catch (error) {
      console.error("Couldn't email a problem", error);
    }
  }
}

/** Counts kept 90 days; a kind not seen for 90 days goes. Returns how many kinds went. */
export async function removeOldProblems(db: Database, now = Date.now()) {
  const before = now - PROBLEM_RULES.keepDays * DAY;
  const day = new Date(before).toISOString().slice(0, 10);
  const [, , gone] = await db.$client.batch([
    db.$client.prepare(`delete from problem_day where day < ?1`).bind(day),
    db.$client.prepare(`delete from problem_person where last_seen_at < ?1`).bind(before),
    db.$client.prepare(`delete from problem where last_seen_at < ?1`).bind(before),
  ]);
  return gone?.meta.changes ?? 0;
}
