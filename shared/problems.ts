import type { HistoryPerson, HistoryWatch } from "./historyWatch";
import type { DatabaseForecast, DatabasePart, LargeAccount } from "./databaseSize";
// Problems (H4, owner's choices 2026-12-09): every error from the server and from people's
// browsers, and the warnings about Fennl's services, grouped by kind for the admin console's
// Records › Problems. The owner is emailed the first time a kind appears, when it comes back after
// a quiet day, and on a burst; nothing else emails.

export const PROBLEM_SOURCES = [
  "server",
  "browser",
  "housekeeping",
  "import",
  "ai",
  "email",
  "limits",
  /** The AI company's models: a newer one out, or one Fennl uses retiring (U68). */
  "models",
] as const;
export type ProblemSource = (typeof PROBLEM_SOURCES)[number];

export const SOURCE_WORDS: Record<ProblemSource, string> = {
  server: "Server",
  browser: "People’s browsers",
  housekeeping: "Housekeeping",
  import: "Imports",
  ai: "AI imports",
  email: "Emails",
  limits: "Service limits",
  models: "AI models",
};

/**
 * Sources whose new kinds, and kinds back after a quiet day, email the owner. The others (one
 * import failing, one AI read failing, one email bouncing happen in ordinary use) email only on
 * a burst.
 */
export const EMAIL_WHEN_NEW: ReadonlySet<ProblemSource> = new Set([
  "server",
  "browser",
  "housekeeping",
  "limits",
  "models",
]);

export const PROBLEM_RULES = {
  /** Times in an hour that make a burst. */
  burstPerHour: 20,
  /** A kind not seen for this long counts as back when it happens again. */
  quietMs: 24 * 60 * 60 * 1000,
  /** Housekeeping still failing is emailed again after this long. */
  againAfterMs: 24 * 60 * 60 * 1000,
  /** Problem emails a day at most, so a storm can't flood the inbox. */
  emailsPerDay: 20,
  /** Each day's counts, and who met a problem, are kept this long; so is a kind not seen since. */
  keepDays: 90,
  /** People kept for each problem (the most recent). */
  peopleKept: 20,
  titleChars: 160,
  detailChars: 2000,
  placeChars: 120,
  /** Reports the app may send an hour, from one person (or one connection signed out). */
  reportsPerHour: 30,
} as const;

/** The services Fennl runs on (checked 2026-12-09). */
export const SERVICE_LIMITS = {
  /** Cloudflare D1: 10 GB for one database; the owner is emailed at 8 GB. */
  databaseBytes: 10 * 1024 ** 3,
  databaseWarnBytes: 8 * 1024 ** 3,
  /** Resend's free plan (resend.com/pricing): 100 emails a day, 3,000 a month; warned at 80%. */
  emailsPerDay: 100,
  emailsPerMonth: 3000,
  warnShare: 0.8,
  /** Cloudflare R2: 10 GB free, then $0.015 a GB a month ($0.0185 from March 15, 2027). */
  storageFreeBytes: 10 * 1024 ** 3,
  storageCentsPerGbMonth: 1.5,
  /** The site check runs every 15 minutes; none for this long reads as not checking. */
  siteCheckStaleMs: 45 * 60 * 1000,
} as const;

export type ProblemState = "new" | "back" | null;

export interface ProblemView {
  fingerprint: string;
  source: ProblemSource;
  title: string;
  place: string | null;
  release: string | null;
  detail: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  /** All time. */
  count: number;
  /** In the period shown. */
  recent: number;
  people: { id: string; name: string }[];
  peopleCount: number;
  /** New or back since an admin last looked. */
  state: ProblemState;
  fixedAt: string | null;
  emailedAt: string | null;
}

/** The database on Records › Problems: its size now, and from the daily measure (2026-12-18). */
export interface DatabaseStatus {
  bytes: number | null;
  limit: number;
  /** Growth and months left; null until a week has been measured. */
  forecast: DatabaseForecast | null;
  /** The newest daily measure; null before the first. */
  measured: {
    day: string;
    bytes: number;
    parts: Partial<Record<DatabasePart, number>>;
    /** name: the account's name, else its email; null when the account is gone. */
    largest: (LargeAccount & { name: string | null })[];
  } | null;
  /**
   * Version history near its limit (U66), from the newest measure; null before the first. Each
   * person with their name (else email) and email; null when the account is gone.
   */
  history:
    | (Omit<HistoryWatch, "people"> & {
        people: (HistoryPerson & { name: string | null; email: string | null })[];
      })
    | null;
}

export interface ServiceStatus {
  site: { checkedAt: string | null };
  database: DatabaseStatus;
  emails: { today: number; month: number; perDay: number; perMonth: number };
  storage: { bytes: number; costCents: number };
  ai: { costMicroUsd: number; alertMicroUsd: number; pauseMicroUsd: number };
}

export interface ProblemsPage {
  problems: ProblemView[];
  services: ServiceStatus;
}

export const PROBLEM_SHOWS = ["open", "fixed", "all"] as const;
export type ProblemShow = (typeof PROBLEM_SHOWS)[number];

/** What the app sends when something goes wrong in a browser (POST /api/problems). */
export interface BrowserProblemReport {
  /** "error": a crash or an uncaught error; "stuck": changes waiting on the device 10 minutes. */
  kind: "error" | "stuck";
  message: string;
  stack?: string;
  /** The page, with ids taken out ("/recipes/:id"). */
  page: string;
  release: string;
}

export function isBrowserProblemReport(value: unknown): value is BrowserProblemReport {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    (v.kind === "error" || v.kind === "stuck") &&
    typeof v.message === "string" &&
    v.message.length > 0 &&
    v.message.length <= 2000 &&
    (v.stack === undefined || (typeof v.stack === "string" && v.stack.length <= 8000)) &&
    typeof v.page === "string" &&
    v.page.length <= 300 &&
    typeof v.release === "string" &&
    v.release.length <= 40
  );
}

const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}/gi;

/** A page's address with ids taken out, so one kind of problem groups across recipes. */
export function pageOf(path: string): string {
  return path.replace(ID, ":id").slice(0, PROBLEM_RULES.placeChars);
}

/**
 * An error's words as a kind: ids and long numbers taken out, one line, so the same error with
 * different values groups together.
 */
export function kindOf(message: string): string {
  return message
    .replace(ID, ":id")
    .replace(/\d{3,}/g, "N")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, PROBLEM_RULES.titleChars);
}

/** The storage cost this month, in cents: what's past R2's free 10 GB. */
export function storageCents(bytes: number): number {
  const over = Math.max(0, bytes - SERVICE_LIMITS.storageFreeBytes) / 1024 ** 3;
  return Math.round(over * SERVICE_LIMITS.storageCentsPerGbMonth);
}
