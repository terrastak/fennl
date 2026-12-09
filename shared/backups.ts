// Backups (H3, owner's choices 2026-12-09): a copy of each person's recipes kept each night, every
// night's for 30 days, then one a month for a year, restored by an admin from the account page.
// What the admin console reads and sends, and the rules for which copies are kept.

export const BACKUP_RULES = {
  /** Every copy newer than this many days is kept. */
  days: 30,
  /** Then the account as it was on the 1st of each of this many months. */
  months: 12,
  /** Nightly copies start at this hour (UTC): 1 am in California, 4 am in New York. */
  hourUtc: 9,
} as const;

const DAY = 24 * 60 * 60 * 1000;

/** When tonight's copies started (or start): the latest BACKUP_RULES.hourUtc at or before now. */
export function nightStart(now: number): number {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), BACKUP_RULES.hourUtc);
  return start <= now ? start : start - DAY;
}

/**
 * Which of an account's copies to keep (their times): every copy from the last 30 days; for each of
 * the last 12 months' 1st, the last copy taken before it (the account as it was that day; a copy
 * is only taken on a night the account changed, so an older copy can stand for a later month);
 * and always the newest.
 */
export function keptCopies(takenAts: number[], now: number): Set<number> {
  const sorted = [...takenAts].sort((a, b) => a - b);
  const keep = new Set<number>();
  const newest = sorted.at(-1);
  if (newest === undefined) return keep;
  keep.add(newest);
  for (const at of sorted) if (at > now - BACKUP_RULES.days * DAY) keep.add(at);
  const d = new Date(now);
  for (let m = 0; m < BACKUP_RULES.months; m++) {
    const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - m, 1);
    let before: number | undefined;
    for (const at of sorted) if (at < first) before = at;
    if (before !== undefined) keep.add(before);
  }
  return keep;
}

/** One copy, as the account page lists it. */
export interface BackupCopy {
  id: string;
  takenAt: string;
  /** Kept as one of the monthly copies (older than 30 days). */
  monthly: boolean;
  recipes: number;
  bytes: number;
}

export interface BackupList {
  copies: BackupCopy[];
}

/** A copy compared with the account now (GET .../backups/:id/compare). */
export interface BackupComparison {
  takenAt: string;
  /** Recipes in the copy that are in Trash, deleted for good or gone now. */
  deleted: { id: string; title: string }[];
  /** Recipes in both whose words or categories differ. */
  changed: { id: string; title: string }[];
  /** Recipes now that the copy doesn't have (or had in Trash). */
  added: { id: string; title: string }[];
  /** Categories, stars, hearts, notes, made-it days, photos and drafts that differ. */
  otherDifferences: number;
}

export const RESTORE_HOWS = ["missing", "replace"] as const;
export type RestoreHow = (typeof RESTORE_HOWS)[number];

export function isRestoreHow(value: unknown): value is RestoreHow {
  return (RESTORE_HOWS as readonly unknown[]).includes(value);
}

/** What a restore did (POST .../backups/:id/restore). */
export interface RestoreResult {
  /** Recipes brought back from Trash, from being deleted for good, or from nothing. */
  broughtBack: number;
  /** Recipes given the copy's words and categories (each kept a history version first). */
  changed: number;
  /** Recipes added since that went to Trash (replace only). */
  toTrash: number;
  /** Other records written back or removed. */
  otherRecords: number;
  /** Photos left out because their files had already been deleted. */
  photosGone: number;
}

/** The nightly copies and the monthly check, for Records › Backups. */
export interface BackupStatus {
  lastNight: {
    at: string;
    copied: number;
    unchanged: number;
    failed: number;
    /** Accounts still waiting when the run ran out of time (carried on next hour). */
    waiting: number;
  } | null;
  lastCheck: {
    at: string;
    checked: number;
    problems: string[];
  } | null;
  accounts: number;
  copies: number;
  bytes: number;
}

/** "Last night", "Dec 8", or "Nov 1, 2025" in another year, in the admin's time zone. */
export function copyDay(takenAt: string, now: number, timeZone = "UTC"): string {
  const at = Date.parse(takenAt);
  if (at >= nightStart(now)) return "Last night";
  const sameYear =
    new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(at) ===
    new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(now);
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(at);
}
