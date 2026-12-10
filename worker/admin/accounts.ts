import { and, count, desc, eq, inArray, isNull, max, or, sql } from "drizzle-orm";
import type {
  AccountAdminGrant,
  AccountDetail,
  AccountGrant,
  AccountMatch,
  AccountOverride,
  PlanLimitRow,
} from "../../shared/adminAccounts";
import { isEmailProblem } from "../../shared/emailDelivery";
import { TIERS, isLimitKey, type LimitKey } from "../../shared/entitlements";
import type { Database } from "../db/client";
import {
  account,
  adminGrant,
  device,
  feedback,
  limitOverride,
  member,
  organization,
  planLimits,
  premiumGrant,
  promoCode,
  session,
  user,
} from "../db/schema";
import { emailHistory, previousEmails, waitingEmailChange } from "../account/emailChange";
import { activeDevices } from "../devices/devices";
import { forgetCachedPlanLimits, householdEntitlements } from "../entitlements/entitlements";
import { householdPhotos, householdUsage, usageWithLimits } from "../limits/usage";

// The admin console's account tools (phase B7): finding an account, what its page shows, and
// the limit changes. The routes in worker/admin/accountRoutes.ts check the admin, record each
// action in the audit log first, and ask for the passkey again where CLAUDE.md requires it.

const PERSONAL_PREFIX = "personal-";

/** The longest query searched: an email address can be at most 254 characters. */
const MAX_QUERY_LENGTH = 254;

/**
 * Accounts whose email or name contains the query (2 to 254 characters), newest first, with an
 * account whose whole email is the query ahead of the rest. It matches with instr rather than
 * LIKE: D1 refuses a LIKE pattern over 50 bytes, which made a whole email address answer 500,
 * and instr takes "%" and "_" literally with no escaping.
 */
export async function searchAccounts(db: Database, query: string): Promise<AccountMatch[]> {
  const q = query.trim().toLowerCase();
  if (q.length < 2 || q.length > MAX_QUERY_LENGTH) return [];
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      emailVerifiedAt: user.emailVerifiedAt,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(
      or(sql`instr(lower(${user.email}), ${q}) > 0`, sql`instr(lower(${user.name}), ${q}) > 0`),
    )
    .orderBy(desc(sql`lower(${user.email}) = ${q}`), desc(user.createdAt))
    .limit(25)
    .all();
  return rows.map((row) => ({
    ...row,
    emailVerifiedAt: row.emailVerifiedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

/** The household an account works in, without creating one (unlike activeHouseholdFor). */
export async function accountHousehold(db: Database, userId: string) {
  const rows = await db
    .select({ id: organization.id, name: organization.name, slug: organization.slug })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(eq(member.userId, userId))
    .all();
  return rows.find((r) => !r.slug.startsWith(PERSONAL_PREFIX)) ?? rows[0] ?? null;
}

/** accountHousehold for many people at once, in one query (Needs attention, U15). */
export async function accountHouseholds(
  db: Database,
  userIds: string[],
): Promise<Map<string, { id: string; name: string; slug: string }>> {
  const answer = new Map<string, { id: string; name: string; slug: string }>();
  if (userIds.length === 0) return answer;
  const rows = await db
    .select({
      userId: member.userId,
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
    })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(sql`${member.userId} in (select value from json_each(${JSON.stringify(userIds)}))`)
    .all();
  for (const { userId, ...household } of rows) {
    const current = answer.get(userId);
    // A shared household wins over the personal one, as in accountHousehold.
    if (
      !current ||
      (current.slug.startsWith(PERSONAL_PREFIX) && !household.slug.startsWith(PERSONAL_PREFIX))
    ) {
      answer.set(userId, household);
    }
  }
  return answer;
}

export async function findAccount(db: Database, userId: string) {
  return db.select().from(user).where(eq(user.id, userId)).get();
}

export async function accountDetail(db: Database, userId: string): Promise<AccountDetail | null> {
  const person = await findAccount(db, userId);
  if (!person) return null;
  const household = await accountHousehold(db, userId);

  const [
    methods,
    sessionSeen,
    deviceSeen,
    grants,
    members,
    waiting,
    previous,
    history,
    givenByAdmin,
    unread,
  ] = await Promise.all([
    db
      .select({ providerId: account.providerId })
      .from(account)
      .where(eq(account.userId, userId))
      .all(),
    db
      .select({ at: max(session.updatedAt) })
      .from(session)
      // Not an admin acting as them (phase C12): that isn't the person being seen.
      .where(and(eq(session.userId, userId), isNull(session.impersonatedBy)))
      .get(),
    db
      .select({ at: max(device.lastSeenAt) })
      .from(device)
      .where(eq(device.userId, userId))
      .get(),
    db
      .select({
        code: promoCode.code,
        label: promoCode.label,
        tier: premiumGrant.tier,
        usedAt: premiumGrant.createdAt,
        endsAt: premiumGrant.endsAt,
        accessUntil: promoCode.accessUntil,
        revokedAt: premiumGrant.revokedAt,
      })
      .from(premiumGrant)
      .innerJoin(promoCode, eq(premiumGrant.promoCodeId, promoCode.id))
      .where(eq(premiumGrant.userId, userId))
      .orderBy(desc(premiumGrant.createdAt))
      .all(),
    household
      ? db
          .select({ name: user.name, email: user.email })
          .from(member)
          .innerJoin(user, eq(member.userId, user.id))
          .where(eq(member.organizationId, household.id))
          .all()
      : Promise.resolve([]),
    waitingEmailChange(db, userId),
    previousEmails(db, userId, person.email),
    emailHistory(db, userId),
    db
      .select({
        tier: adminGrant.tier,
        startsAt: adminGrant.startsAt,
        endsAt: adminGrant.endsAt,
        revokedAt: adminGrant.revokedAt,
        createdAt: adminGrant.createdAt,
        by: user.name,
      })
      .from(adminGrant)
      .leftJoin(user, eq(adminGrant.createdBy, user.id))
      .where(eq(adminGrant.userId, userId))
      .orderBy(desc(adminGrant.createdAt))
      .all(),
    db
      .select({ count: count() })
      .from(feedback)
      .where(and(eq(feedback.userId, userId), isNull(feedback.readAt)))
      .get(),
  ]);

  const plan = household ? await householdEntitlements(db, household.id) : null;
  const usage =
    household && plan
      ? usageWithLimits(
          await householdUsage(db, household.id),
          plan,
          await householdPhotos(db, household.id),
        )
      : null;

  const seen = [sessionSeen?.at, deviceSeen?.at]
    .filter((d): d is Date => d instanceof Date)
    .sort((a, b) => b.getTime() - a.getTime())[0];

  return {
    id: person.id,
    name: person.name,
    email: person.email,
    emailVerified: person.emailVerified,
    emailVerifiedAt: person.emailVerifiedAt?.toISOString() ?? null,
    pendingEmailChange: waiting?.expiresAt
      ? {
          email: waiting.newEmail,
          expiresAt: waiting.expiresAt.toISOString(),
          bySupport: waiting.adminUserId !== null,
        }
      : null,
    previousEmails: [...previous.keys()],
    emailHistory: history,
    role: person.role ?? null,
    createdAt: person.createdAt.toISOString(),
    lastSeenAt: seen?.toISOString() ?? null,
    signInMethods: [...new Set(methods.map((m) => m.providerId))],
    mustChangePassword: person.mustChangePassword ?? false,
    suspension: person.suspendedAt
      ? {
          since: person.suspendedAt.toISOString(),
          message: person.suspensionMessage ?? "",
          blocksExport: person.suspensionBlocksExport,
        }
      : null,
    deleteAfter: person.deleteAfter?.toISOString() ?? null,
    household: household ? { id: household.id, name: household.name, members } : null,
    plan,
    grants: grants.map((g): AccountGrant => ({
      code: g.code,
      label: g.label,
      tier: g.tier,
      usedAt: g.usedAt.toISOString(),
      endsAt: (g.revokedAt ?? g.endsAt ?? g.accessUntil)?.toISOString() ?? null,
      ended: g.revokedAt !== null,
    })),
    devices: household
      ? await activeDevices(db, { userId, householdId: household.id, sessionId: "" }, "")
      : [],
    overrides: household ? await householdOverrides(db, household.id) : [],
    usage,
    photos: usage?.photos ?? null,
    emailProblem: isEmailProblem(person.emailProblem) ? person.emailProblem : null,
    adminGrants: givenByAdmin.map((g): AccountAdminGrant => ({
      tier: g.tier === "household" ? "household" : "individual",
      startsAt: g.startsAt.toISOString(),
      endsAt: g.endsAt.toISOString(),
      revokedAt: g.revokedAt?.toISOString() ?? null,
      by: g.by ?? null,
      createdAt: g.createdAt.toISOString(),
    })),
    unreadFeedback: unread?.count ?? 0,
  };
}

export async function householdOverrides(
  db: Database,
  householdId: string,
): Promise<AccountOverride[]> {
  const rows = await db
    .select()
    .from(limitOverride)
    .where(eq(limitOverride.householdId, householdId))
    .all();
  return rows.flatMap((row) =>
    isLimitKey(row.key)
      ? [
          {
            key: row.key,
            value: row.value,
            expiresAt: row.expiresAt?.toISOString() ?? null,
            note: row.note,
            createdAt: row.createdAt.toISOString(),
          },
        ]
      : [],
  );
}

/** Sets (or replaces) one override for a household. */
export async function setOverride(
  db: Database,
  householdId: string,
  input: { key: LimitKey; value: number | null; expiresAt: Date | null; note: string | null },
  adminId: string,
  now = new Date(),
): Promise<void> {
  const row = {
    id: crypto.randomUUID(),
    householdId,
    key: input.key,
    value: input.value,
    expiresAt: input.expiresAt,
    note: input.note,
    createdBy: adminId,
    createdAt: now,
  };
  await db
    .insert(limitOverride)
    .values(row)
    .onConflictDoUpdate({
      target: [limitOverride.householdId, limitOverride.key],
      set: {
        value: row.value,
        expiresAt: row.expiresAt,
        note: row.note,
        createdBy: row.createdBy,
        createdAt: row.createdAt,
      },
    });
}

export async function removeOverride(db: Database, householdId: string, key: LimitKey) {
  const removed = await db
    .delete(limitOverride)
    .where(and(eq(limitOverride.householdId, householdId), eq(limitOverride.key, key)))
    .returning({ id: limitOverride.id })
    .all();
  return removed.length > 0;
}

/** Signs an account out of every browser: its sessions end and its devices are let go. */
export async function signOutEverywhere(db: Database, userId: string, now = new Date()) {
  const ended = await db
    .delete(session)
    .where(eq(session.userId, userId))
    .returning({ id: session.id })
    .all();
  await db
    .update(device)
    .set({ revokedAt: now, revokedReason: "signed_out" })
    .where(and(eq(device.userId, userId), isNull(device.revokedAt)));
  return ended.length;
}

export async function setMustChangePassword(db: Database, userId: string, value: boolean) {
  await db.update(user).set({ mustChangePassword: value }).where(eq(user.id, userId));
}

/** The tiers plan_limits holds: the real ones, and "trial" (lower image quotas). */
export const LIMIT_TIERS = [...TIERS, "trial"] as const;

export function isLimitTier(value: unknown): value is (typeof LIMIT_TIERS)[number] {
  return typeof value === "string" && (LIMIT_TIERS as readonly string[]).includes(value);
}

export async function listPlanLimits(db: Database): Promise<PlanLimitRow[]> {
  const rows = await db.select().from(planLimits).all();
  return rows.flatMap((row) =>
    isLimitKey(row.key)
      ? [{ tier: row.tier, key: row.key, value: row.value, updatedAt: row.updatedAt.toISOString() }]
      : [],
  );
}

export async function planLimit(db: Database, tier: string, key: LimitKey) {
  return db
    .select()
    .from(planLimits)
    .where(and(eq(planLimits.tier, tier), eq(planLimits.key, key)))
    .get();
}

/** Changes one tier limit. Other Worker instances pick it up within a minute (their cache). */
export async function setPlanLimit(
  db: Database,
  tier: string,
  key: LimitKey,
  value: number | null,
  adminId: string,
  now = new Date(),
): Promise<void> {
  const row = { tier, key, value, updatedAt: now, updatedBy: adminId };
  await db
    .insert(planLimits)
    .values(row)
    .onConflictDoUpdate({ target: [planLimits.tier, planLimits.key], set: row });
  forgetCachedPlanLimits();
}

/** A limit's value from the console: a whole number of at least 0, or null for "no limit". */
export function parseLimitValue(
  value: unknown,
): { ok: true; value: number | null } | { ok: false } {
  if (value === null) return { ok: true, value: null };
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1e15) {
    return { ok: true, value };
  }
  return { ok: false };
}

/** Accounts by ID, for the activity log's names. */
export async function accountNames(db: Database, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const rows = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(inArray(user.id, ids))
    .all();
  return new Map(rows.map((r) => [r.id, r.email]));
}
