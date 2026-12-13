import { and, eq, isNotNull, isNull, lte } from "drizzle-orm";
import { ACCOUNT_DELETION } from "../../shared/accountDeletion";
import { SHARPER_HELD_PREFIX } from "../../shared/sharperPhotos";
import { deleteBackupsOf } from "../backups/copy";
import type { Database } from "../db/client";
import {
  emailMessage,
  extensionLink,
  importJob,
  organization,
  session,
  sharperPhoto,
  user,
} from "../db/schema";
import { endFamily, familyFor, leaveFamily } from "../family/family";
import { personalSlug } from "../household/household";
import { removeJobPhotos } from "../import/jobs";
import { bump, seq, type Statement } from "../sync/push";

// Deleting an account (H2 part 2, owner's choices 2026-12-09, `spec.md` H2 choices 12 to 15).
// Asked for in Settings › Account: the person is signed out everywhere at once, their stars,
// notes and "made it" days on other people's recipes are hidden from those devices (marked
// deleted, with a new server_seq, so devices learn at the next sync), and the account waits 7
// days. Signing in during the wait cancels it and brings those back. After 7 days the hourly job
// deletes it: out of any family, their photos and files in R2, their nightly copies, then the
// account row, which takes everything else that's theirs with it (the tables' foreign keys).
// The admin log and AI spending records stay, holding only an id.

export type DeletionProblem = "family_starter";

const DAY = 24 * 60 * 60 * 1000;

/** Rows a person wrote on recipes someone else owns: hidden when deletion is asked for. */
const ON_OTHERS = ["recipe_opinion", "recipe_note", "recipe_made"] as const;

/** At most this many rows changed in one batch (each its own statement). */
const CHUNK = 50;

/**
 * Marks rows deleted (or not) one statement each, every row with its own new server_seq, so a
 * device pulling in pages never misses one.
 */
async function restamp(
  db: Database,
  rows: { table: (typeof ON_OTHERS)[number]; key: string; params: unknown[] }[],
  deletedAt: number | null,
  now: number,
) {
  const d1 = db.$client;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const statements: Statement[] = chunk.map((row, k) => ({
      sql: `update ${row.table} set deleted_at = ?1, updated_at = ?2, server_seq = ${seq(k + 1)}
        where ${row.key}`,
      params: [deletedAt, now, ...row.params],
    }));
    statements.push(bump(chunk.length));
    await d1.batch(statements.map((s) => d1.prepare(s.sql).bind(...s.params)));
  }
}

/** The person's rows on others' recipes, still showing (or hidden at `hiddenAt`). */
async function rowsOnOthers(db: Database, userId: string, hiddenAt: number | null) {
  const rows: { table: (typeof ON_OTHERS)[number]; key: string; params: unknown[] }[] = [];
  for (const table of ON_OTHERS) {
    const state = hiddenAt === null ? "deleted_at is null" : "deleted_at = ?2";
    const key = table === "recipe_opinion" ? "recipe_id, user_id" : "id";
    const { results } = await db.$client
      .prepare(
        `select ${key} from ${table} where user_id = ?1 and owner_user_id <> ?1 and ${state}`,
      )
      .bind(...(hiddenAt === null ? [userId] : [userId, hiddenAt]))
      .all<{ id?: string; recipe_id?: string; user_id?: string }>();
    for (const r of results) {
      rows.push(
        table === "recipe_opinion"
          ? { table, key: "recipe_id = ?3 and user_id = ?4", params: [r.recipe_id, r.user_id] }
          : { table, key: "id = ?3", params: [r.id] },
      );
    }
  }
  return rows;
}

/**
 * "Delete account": waits 7 days. Refused for a family's starter, who hands it over or ends it
 * first (choice 14). Answers when it will be deleted.
 */
export async function requestDeletion(
  db: Database,
  userId: string,
  now = new Date(),
): Promise<{ ok: true; deleteAfter: Date } | { ok: false; problem: DeletionProblem }> {
  const fam = await familyFor(db, userId);
  if (fam?.starterUserId === userId) return { ok: false, problem: "family_starter" };
  const deleteAfter = new Date(now.getTime() + ACCOUNT_DELETION.days * DAY);
  await db.update(user).set({ deletionRequestedAt: now, deleteAfter }).where(eq(user.id, userId));
  await restamp(db, await rowsOnOthers(db, userId, null), now.getTime(), now.getTime());
  // Signed out everywhere, and the browser extensions disconnected.
  await db.batch([
    db.delete(session).where(eq(session.userId, userId)),
    db
      .update(extensionLink)
      .set({ revokedAt: now, revokedReason: "account_deletion" })
      .where(and(eq(extensionLink.userId, userId), isNull(extensionLink.revokedAt))),
  ]);
  return { ok: true, deleteAfter };
}

/**
 * Signing in while the account waits to be deleted cancels it, and brings back the stars, notes
 * and "made it" days hidden when it was asked for. True when there was one to cancel.
 */
export async function cancelDeletion(db: Database, userId: string, now = new Date()) {
  const row = await db
    .select({ requestedAt: user.deletionRequestedAt })
    .from(user)
    .where(eq(user.id, userId))
    .get();
  if (!row?.requestedAt) return false;
  const cleared = await db
    .update(user)
    .set({ deletionRequestedAt: null, deleteAfter: null })
    .where(and(eq(user.id, userId), isNotNull(user.deletionRequestedAt)))
    .returning({ id: user.id });
  if (cleared.length === 0) return false;
  const hiddenAt = row.requestedAt.getTime();
  await restamp(db, await rowsOnOthers(db, userId, hiddenAt), null, now.getTime());
  return true;
}

/** Deletes every object under a prefix. */
async function removePrefix(bucket: R2Bucket, prefix: string) {
  let cursor: string | undefined;
  for (;;) {
    const listed = await bucket.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
    const keys = listed.objects.map((o) => o.key);
    if (keys.length > 0) await bucket.delete(keys);
    if (!listed.truncated) return;
    cursor = listed.cursor;
  }
}

/**
 * Deletes one account for good: out of its family (ended, if it still started one), its photos,
 * files and import photos in R2, its nightly copies, its email records, then the account, which
 * takes everything else that's its own (recipes, categories, drafts, devices, extensions, saved
 * searches, notes, feedback and the rest) through the tables' foreign keys.
 */
export async function deleteAccount(env: Env, db: Database, userId: string): Promise<boolean> {
  const fam = await familyFor(db, userId);
  if (fam?.starterUserId === userId) await endFamily(db, userId);
  else if (fam) await leaveFamily(db, userId);

  const [jobs, held] = await Promise.all([
    db.select({ id: importJob.id }).from(importJob).where(eq(importJob.userId, userId)).all(),
    db
      .select({ recipeId: sharperPhoto.recipeId })
      .from(sharperPhoto)
      .where(and(eq(sharperPhoto.ownerUserId, userId), isNotNull(sharperPhoto.heldAt)))
      .all(),
  ]);
  await removePrefix(env.IMAGES, `${userId}/`);
  await removePrefix(env.IMAGES, `shared-files/${userId}/`);
  for (const job of jobs) await removeJobPhotos(env.IMAGES, job.id);
  if (held.length > 0) {
    await env.IMAGES.delete(held.map((h) => `${SHARPER_HELD_PREFIX}${h.recipeId}`));
  }
  await deleteBackupsOf(db, env.BACKUPS, userId);

  const [, , removed] = await db.batch([
    db.delete(emailMessage).where(eq(emailMessage.userId, userId)),
    db.delete(organization).where(eq(organization.slug, personalSlug(userId))),
    db.delete(user).where(eq(user.id, userId)).returning({ id: user.id }),
  ]);
  return removed.length > 0;
}

/** The hourly job: accounts whose 7 days are over. Returns how many were deleted. */
export async function deleteDueAccounts(env: Env, db: Database, now = new Date()) {
  const due = await db
    .select({ id: user.id })
    .from(user)
    // Never while suspended: the account is kept as the record (suspension.ts); its deletion
    // goes ahead once the suspension is lifted.
    .where(and(isNotNull(user.deleteAfter), lte(user.deleteAfter, now), isNull(user.suspendedAt)))
    .limit(20)
    .all();
  let deleted = 0;
  for (const { id } of due) if (await deleteAccount(env, db, id)) deleted += 1;
  return deleted;
}
