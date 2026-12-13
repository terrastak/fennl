import { sql, type SQL } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";

// Suspended accounts keep everything (owner's choices 2026-12-13): an account is most likely
// suspended for abuse, and what it held is kept as the record. While suspended, nothing of theirs
// is deleted by Fennl's own clean-ups: photos (the 90-day countdown and unused ones), Trash,
// imports waiting for review, nightly copies, a deletion they'd asked for, and the account's
// records (what happened, emails sent). An admin's Remove photo still removes a photo.
//
// Once lifted, Trash, waiting imports and unused photos get at least 14 days more: each goes at
// its usual time or 14 days after the lifting, whichever is later. The photo countdown's date
// moves the same way when the suspension is lifted (worker/admin/safetyRoutes.ts).

export const AFTER_LIFTED_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

/** Since when a lifted suspension still holds things back (14 days before `now`). */
export const liftedSince = (now: number) => now - AFTER_LIFTED_DAYS * DAY;

/** People suspended now, for a plain SQL statement. */
export const SUSPENDED_USERS = "(select id from user where suspended_at is not null)";

/**
 * People suspended now or lifted in the last 14 days, for a plain SQL statement; `param` is the
 * placeholder bound to liftedSince(now), such as "?3".
 */
export const heldUsers = (param: string) =>
  `(select id from user where suspended_at is not null or unsuspended_at > ${param})`;

/** A drizzle condition: `column` isn't a suspended person. */
export const notSuspended = (column: AnySQLiteColumn): SQL =>
  sql`${column} not in (select id from user where suspended_at is not null)`;

/** A drizzle condition: `column` isn't a person suspended now or lifted in the last 14 days. */
export const notHeld = (column: AnySQLiteColumn, now: number): SQL =>
  sql`${column} not in (select id from user where suspended_at is not null or unsuspended_at > ${liftedSince(now)})`;
