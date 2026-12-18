// The database's size over time (owner's request 2026-12-18, Records › Problems): measured once a
// day by the hourly job (worker/problems/database.ts), so the page can say how fast it grows, how
// long until D1's 10 GB at that pace, what takes the space and which accounts are largest. A
// per-table measure is the length of every value in its rows (D1 has no `dbstat`), so the parts
// are close, not exact; what they don't cover (indexes, free pages) is "Indexes and the rest".

/** The groups the page shows, in its order. */
export const DATABASE_PARTS = [
  "recipes",
  "history",
  "drafts",
  "accounts",
  "records",
  "other",
] as const;
export type DatabasePart = (typeof DATABASE_PARTS)[number];

export const DATABASE_PART_WORDS: Record<DatabasePart | "rest", string> = {
  recipes: "Recipes, categories and photo records",
  history: "Version history",
  drafts: "Drafts and waiting imports",
  accounts: "Accounts, sign-ins and devices",
  records: "Fennl’s own records",
  other: "Everything else",
  rest: "Indexes and the rest",
};

/** Which group each table belongs to; a table not named here is "other". */
const TABLE_PARTS: Record<string, DatabasePart> = {
  recipe: "recipes",
  recipe_category: "recipes",
  recipe_opinion: "recipes",
  recipe_made: "recipes",
  recipe_note: "recipes",
  recipe_photo: "recipes",
  category: "recipes",
  image: "recipes",
  photo_arrangement: "recipes",
  sharper_photo: "recipes",
  saved_search: "recipes",
  duplicate_dismissal: "recipes",
  recipe_version: "history",
  recipe_draft: "drafts",
  import_job: "drafts",
  user: "accounts",
  session: "accounts",
  account: "accounts",
  verification: "accounts",
  passkey: "accounts",
  organization: "accounts",
  member: "accounts",
  invitation: "accounts",
  family: "accounts",
  family_invite: "accounts",
  device: "accounts",
  extension_link: "accounts",
  push_subscription: "accounts",
  timer_alert: "accounts",
  email_change: "accounts",
  premium_grant: "accounts",
  admin_grant: "accounts",
  photo_grace: "accounts",
  account_backup: "accounts",
  account_event: "records",
  email_message: "records",
  problem: "records",
  problem_day: "records",
  problem_person: "records",
  usage_day: "records",
  usage_feature: "records",
  database_day: "records",
  admin_audit_log: "records",
  admin_handled: "records",
  ai_usage: "records",
  ai_outcome: "records",
  reading_gap: "records",
  reading_gap_fixed: "records",
  rate_limit: "records",
  feedback: "records",
  shared_file: "records",
  invite_request: "records",
};

export function partOf(table: string): DatabasePart {
  return TABLE_PARTS[table] ?? "other";
}

/** An account's share: its recipes' text, its version history and its drafts. */
export interface LargeAccount {
  userId: string;
  bytes: number;
  recipes: number;
}

/** One day's measure, as kept in `database_day`. */
export interface DatabaseDay {
  day: string;
  bytes: number;
  parts: Partial<Record<DatabasePart, number>>;
  largest: LargeAccount[];
}

export interface DatabaseForecast {
  /** Growth over the last 30 days (worked out from as many days as there are, at least 7). */
  growth30: number;
  /** Months until the limit at that pace; null when it isn't growing. */
  monthsLeft: number | null;
  /** How many days the measure covers (7 to 30). */
  spanDays: number;
}

const DAY = 24 * 60 * 60 * 1000;
const MONTH_DAYS = 30.44;

/**
 * How fast the database grows, from the daily measures (any order): the newest against the
 * oldest within 30 days of it. Null with less than a week to go on.
 */
export function databaseForecast(
  days: { day: string; bytes: number }[],
  limit: number,
): DatabaseForecast | null {
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const latest = sorted[sorted.length - 1];
  if (!latest) return null;
  const end = Date.parse(latest.day);
  const first = sorted.find((d) => end - Date.parse(d.day) <= 30 * DAY) ?? latest;
  const spanDays = Math.round((end - Date.parse(first.day)) / DAY);
  if (spanDays < 7) return null;
  const perDay = (latest.bytes - first.bytes) / spanDays;
  return {
    growth30: Math.round(perDay * 30),
    monthsLeft: perDay > 0 ? Math.max(0, (limit - latest.bytes) / (perDay * MONTH_DAYS)) : null,
    spanDays,
  };
}
