import type { Database } from "../db/client";
import { withinRateLimit } from "../rateLimit";

// Limits by the address typed, wherever the attempt comes from (H1, owner's choices 2026-12-09).
// Better Auth's own limits count by connection (worker/auth/options.ts), so someone guessing one
// person's password from many places, or flooding their inbox with reset emails, isn't stopped by
// them. Counted against the address as typed (lower case), whether or not an account has it, so
// the answer never tells anyone which addresses have accounts.

export const SIGN_IN_LIMITS = {
  /** Wrong passwords for one address within `windowMs` before it must wait. */
  wrongPasswords: 5,
  windowMs: 15 * 60_000,
  /** How long it waits, from the last wrong password. */
  waitMs: 15 * 60_000,
  /** Password reset emails to one address an hour. */
  resetEmailsPerHour: 5,
} as const;

const key = (email: string) => `fennl:wrong-password:${email.trim().toLowerCase()}`;

/**
 * Counts a wrong password for the address. The count starts again once `windowMs` has passed
 * since its first; the one that reaches the limit starts the wait. Kept in Better Auth's
 * rate_limit table, like Fennl's other limits (worker/rateLimit.ts).
 */
export async function countWrongPassword(db: Database, email: string, now = Date.now()) {
  const { wrongPasswords, windowMs } = SIGN_IN_LIMITS;
  await db.$client
    .prepare(
      `insert into rate_limit (id, key, count, last_request) values (?1, ?2, 1, ?3)
       on conflict (key) do update set
         count = case when last_request <= ?3 - ?4 then 1 else count + 1 end,
         last_request = case
           when last_request <= ?3 - ?4 then ?3
           when count + 1 >= ?5 then ?3
           else last_request end`,
    )
    .bind(crypto.randomUUID(), key(email), now, windowMs, wrongPasswords)
    .run();
}

/** When the address may sign in with a password again, or null when it may now. */
export async function passwordWaitUntil(db: Database, email: string, now = Date.now()) {
  const row = await db.$client
    .prepare(`select count, last_request from rate_limit where key = ?1`)
    .bind(key(email))
    .first<{ count: number; last_request: number }>();
  if (!row || row.count < SIGN_IN_LIMITS.wrongPasswords) return null;
  const until = row.last_request + SIGN_IN_LIMITS.waitMs;
  return until > now ? until : null;
}

/** Clears the count once the address signs in. */
export async function clearWrongPasswords(db: Database, email: string) {
  await db.$client.prepare(`delete from rate_limit where key = ?1`).bind(key(email)).run();
}

/** Whether another reset email may go to the address this hour (counting this one). */
export function resetEmailAllowed(db: Database, email: string, now = Date.now()) {
  return withinRateLimit(
    db,
    `reset-email:${email.trim().toLowerCase()}`,
    { max: SIGN_IN_LIMITS.resetEmailsPerHour, windowMs: 60 * 60_000 },
    now,
  );
}

/** The typed address from a sign-in or reset request's body, or null. */
export async function typedEmail(request: Request): Promise<string | null> {
  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  return typeof body?.email === "string" && body.email.length <= 320 ? body.email : null;
}

/** Better Auth's own answer to a reset request, given unchanged when the email isn't sent. */
export const RESET_ANSWER = {
  status: true,
  message: "If this email exists in our system, check your email for the reset link",
};

/** After a password sign-in: a wrong password counts against the address; success clears it. */
export async function settleSignInAttempt(db: Database, request: Request, response: Response) {
  const email = await typedEmail(request);
  if (!email) return;
  if (response.ok) {
    await clearWrongPasswords(db, email);
    return;
  }
  if (response.status !== 401) return;
  const answer = (await response.json().catch(() => null)) as { code?: unknown } | null;
  if (answer?.code === "INVALID_EMAIL_OR_PASSWORD") await countWrongPassword(db, email);
}
