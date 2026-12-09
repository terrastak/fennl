import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import {
  FAMILY_RULES,
  type FamilyChangeProblem,
  type FamilyView,
  type InviteProblem,
  type JoinPreview,
  type JoinProblem,
  type JoinState,
} from "../../shared/family";
import type { Database } from "../db/client";
import { family, familyInvite, member, organization, recipe, session, user } from "../db/schema";
import { householdEntitlements } from "../entitlements/entitlements";
import { ensurePersonalHousehold } from "../household/household";

// Families (G1, owner's choices 2026-12-09, spec.md G1): a shared household of up to max_members
// people who see one recipe box. Its starter invites (by email or a copied link) and removes
// people; a link works once and for 7 days. The family uses its starter's Family Premium, and
// keeps it when it's handed to someone else (family.premium_household_id).

const DAY = 24 * 60 * 60 * 1000;
const FAMILY_SLUG_PREFIX = "family-";

const hex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function hashInviteToken(token: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

export interface FamilyRow {
  householdId: string;
  starterUserId: string | null;
  premiumHouseholdId: string | null;
  createdAt: Date;
}

/** The family a household is, if it is one. */
export async function familyOf(db: Database, householdId: string): Promise<FamilyRow | undefined> {
  return db.select().from(family).where(eq(family.householdId, householdId)).get();
}

/** The family the person is in, if any. */
export async function familyFor(db: Database, userId: string): Promise<FamilyRow | undefined> {
  return db
    .select({
      householdId: family.householdId,
      starterUserId: family.starterUserId,
      premiumHouseholdId: family.premiumHouseholdId,
      createdAt: family.createdAt,
    })
    .from(member)
    .innerJoin(family, eq(member.organizationId, family.householdId))
    .where(eq(member.userId, userId))
    .get();
}

/** Can the person start a family: Family Premium in their own household, and in no family. */
export async function canStartFamily(db: Database, userId: string, now = new Date()) {
  if (await familyFor(db, userId)) return false;
  const own = await ensurePersonalHousehold(db, userId);
  const plan = await householdEntitlements(db, own, now);
  return plan.tier === "household" && (plan.max_members === null || plan.max_members > 1);
}

/** Points every sign-in of the person at the household they now work in. */
async function pointSessionsAt(db: Database, userId: string, householdId: string) {
  await db
    .update(session)
    .set({ activeOrganizationId: householdId })
    .where(eq(session.userId, userId));
}

/** Makes a family with the person as its starter, using their own Family Premium. */
async function startFamily(db: Database, userId: string, now: Date): Promise<string> {
  const own = await ensurePersonalHousehold(db, userId);
  const person = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).get();
  const id = crypto.randomUUID();
  const first = person?.name.trim().split(/\s+/)[0];
  await db.batch([
    db.insert(organization).values({
      id,
      name: first ? `${first}'s family` : "Our family",
      slug: `${FAMILY_SLUG_PREFIX}${id}`,
      createdAt: now,
    }),
    db.insert(member).values({
      id: crypto.randomUUID(),
      organizationId: id,
      userId,
      role: "owner",
      createdAt: now,
    }),
    db.insert(family).values({
      householdId: id,
      starterUserId: userId,
      premiumHouseholdId: own,
      createdAt: now,
    }),
  ]);
  await pointSessionsAt(db, userId, id);
  return id;
}

async function familyMembers(db: Database, householdId: string) {
  return db
    .select({ userId: member.userId, name: user.name, joinedAt: member.createdAt })
    .from(member)
    .innerJoin(user, eq(member.userId, user.id))
    .where(eq(member.organizationId, householdId))
    .orderBy(asc(member.createdAt))
    .all();
}

/** Invites still waiting: not used, not cancelled, not expired. */
async function waitingInvites(db: Database, householdId: string, now: Date) {
  return db
    .select()
    .from(familyInvite)
    .where(
      and(
        eq(familyInvite.householdId, householdId),
        isNull(familyInvite.acceptedAt),
        isNull(familyInvite.cancelledAt),
        gt(familyInvite.expiresAt, now),
      ),
    )
    .orderBy(asc(familyInvite.createdAt))
    .all();
}

/** What Settings › Family shows the person. */
export async function familyView(
  db: Database,
  userId: string,
  now = new Date(),
): Promise<FamilyView> {
  const row = await familyFor(db, userId);
  if (!row) return { family: null, canStart: await canStartFamily(db, userId, now) };
  const [people, invites, plan, own] = await Promise.all([
    familyMembers(db, row.householdId),
    waitingInvites(db, row.householdId, now),
    householdEntitlements(db, row.householdId, now),
    ownPremium(db, userId, now),
  ]);
  const counts = await recipeCounts(
    db,
    people.map((p) => p.userId),
  );
  const starter = row.starterUserId === userId;
  return {
    family: {
      members: people.map((p) => ({
        userId: p.userId,
        name: p.name,
        isYou: p.userId === userId,
        isStarter: p.userId === row.starterUserId,
        joinedAt: p.joinedAt.getTime(),
        recipes: counts.get(p.userId) ?? 0,
      })),
      invites: starter
        ? invites.map((i) => ({
            id: i.id,
            email: i.email,
            createdAt: i.createdAt.getTime(),
            expiresAt: i.expiresAt.getTime(),
          }))
        : [],
      maxMembers: plan.max_members,
      ownPremium: own,
    },
    canStart: false,
  };
}

/** How many recipes each person added, not in Trash. */
export async function recipeCounts(db: Database, userIds: string[]): Promise<Map<string, number>> {
  if (userIds.length === 0) return new Map();
  const rows = await db
    .select({ owner: recipe.ownerUserId, count: sql<number>`count(*)` })
    .from(recipe)
    .where(
      and(
        inArray(recipe.ownerUserId, userIds),
        isNull(recipe.deletedAt),
        isNull(recipe.expungedAt),
      ),
    )
    .groupBy(recipe.ownerUserId)
    .all();
  return new Map(rows.map((r) => [r.owner, r.count]));
}

/**
 * The person's own Premium (their own household's code or admin grant), waiting while they're in
 * a family: null with none, `until` null when it never ends.
 */
export async function ownPremium(
  db: Database,
  userId: string,
  now = new Date(),
): Promise<{ until: number | null } | null> {
  const own = await ensurePersonalHousehold(db, userId);
  const plan = await householdEntitlements(db, own, now);
  if (plan.tier === "free") return null;
  return { until: plan.ends_at ? Date.parse(plan.ends_at) : null };
}

/** Room for one more: people in it plus invites waiting, under the family's max_members. */
async function hasRoom(db: Database, householdId: string, now: Date, exceptInvite?: string) {
  const [people, invites, plan] = await Promise.all([
    familyMembers(db, householdId),
    waitingInvites(db, householdId, now),
    householdEntitlements(db, householdId, now),
  ]);
  if (plan.max_members === null) return true;
  const waiting = invites.filter((i) => i.id !== exceptInvite).length;
  return people.length + waiting < plan.max_members;
}

export type InviteResult =
  | { ok: true; id: string; token: string; householdId: string; expiresAt: Date }
  | { ok: false; problem: InviteProblem };

/**
 * A new invite from the family's starter, starting the family first when the person has Family
 * Premium and isn't in one yet (the family is made with its first invite).
 */
export async function createInvite(
  db: Database,
  userId: string,
  email: string,
  now = new Date(),
): Promise<InviteResult> {
  const row = await familyFor(db, userId);
  if (row && row.starterUserId !== userId) return { ok: false, problem: "not_starter" };
  let householdId = row?.householdId;
  if (!householdId) {
    if (!(await canStartFamily(db, userId, now))) return { ok: false, problem: "cant_start" };
    householdId = await startFamily(db, userId, now);
  }
  if (!(await hasRoom(db, householdId, now))) return { ok: false, problem: "family_full" };
  const token = newToken();
  const id = crypto.randomUUID();
  const expiresAt = new Date(now.getTime() + FAMILY_RULES.inviteDays * DAY);
  await db.insert(familyInvite).values({
    id,
    householdId,
    invitedBy: userId,
    email,
    tokenHash: await hashInviteToken(token),
    createdAt: now,
    expiresAt,
  });
  return { ok: true, id, token, householdId, expiresAt };
}

/** An invite of the caller's family, for the starter to send again or cancel. */
async function starterInvite(db: Database, userId: string, inviteId: string) {
  const row = await familyFor(db, userId);
  if (!row || row.starterUserId !== userId) return null;
  const invite = await db
    .select()
    .from(familyInvite)
    .where(and(eq(familyInvite.id, inviteId), eq(familyInvite.householdId, row.householdId)))
    .get();
  if (!invite || invite.acceptedAt || invite.cancelledAt) return null;
  return invite;
}

/**
 * "Send again": a fresh link (only a hash of each is kept, so the old one stops working) and
 * another 7 days. An expired invite comes back only if there's still room.
 */
export async function renewInvite(
  db: Database,
  userId: string,
  inviteId: string,
  now = new Date(),
) {
  const invite = await starterInvite(db, userId, inviteId);
  if (!invite) return null;
  if (invite.expiresAt <= now && !(await hasRoom(db, invite.householdId, now, invite.id))) {
    return { problem: "family_full" as const };
  }
  const token = newToken();
  const expiresAt = new Date(now.getTime() + FAMILY_RULES.inviteDays * DAY);
  await db
    .update(familyInvite)
    .set({ tokenHash: await hashInviteToken(token), expiresAt })
    .where(eq(familyInvite.id, invite.id));
  return { token, email: invite.email, householdId: invite.householdId, expiresAt };
}

/** "Cancel invite": the link stops working; no email is sent (owner's choice 2026-12-09). */
export async function cancelInvite(
  db: Database,
  userId: string,
  inviteId: string,
  now = new Date(),
) {
  const invite = await starterInvite(db, userId, inviteId);
  if (!invite) return false;
  await db.update(familyInvite).set({ cancelledAt: now }).where(eq(familyInvite.id, invite.id));
  return true;
}

async function inviteByToken(db: Database, token: string) {
  if (!token || token.length > 100) return undefined;
  return db
    .select()
    .from(familyInvite)
    .where(eq(familyInvite.tokenHash, await hashInviteToken(token)))
    .get();
}

function stateOf(
  invite: { acceptedAt: Date | null; cancelledAt: Date | null; expiresAt: Date } | undefined,
  now: Date,
): JoinState {
  if (!invite) return "not_found";
  if (invite.acceptedAt) return "used";
  if (invite.cancelledAt) return "cancelled";
  if (invite.expiresAt <= now) return "expired";
  return "valid";
}

/** Whether a join link works, for sign-up during the invite-only beta (owner's choice 2026-12-09). */
export async function inviteWorks(db: Database, token: string, now = new Date()) {
  return stateOf(await inviteByToken(db, token), now) === "valid";
}

/** What the join page shows before anyone signs in. Never an email address. */
export async function previewInvite(
  db: Database,
  token: string,
  now = new Date(),
): Promise<JoinPreview> {
  const invite = await inviteByToken(db, token);
  const state = stateOf(invite, now);
  if (!invite || state === "not_found" || state === "used") return { state };
  const inviter = await db
    .select({ name: user.name })
    .from(user)
    .where(eq(user.id, invite.invitedBy))
    .get();
  const preview: JoinPreview = { state, inviterName: inviter?.name ?? "" };
  if (state === "valid") {
    const people = await familyMembers(db, invite.householdId);
    preview.memberNames = [
      ...people.filter((p) => p.userId === invite.invitedBy),
      ...people.filter((p) => p.userId !== invite.invitedBy),
    ].map((p) => p.name);
  }
  return preview;
}

export type JoinResult = { ok: true; householdId: string } | { ok: false; problem: JoinProblem };

/**
 * Joins the family a link is for. The person's recipes join it (nothing is moved: the family
 * sees every member's recipes), and their own household and its Premium wait until they leave.
 */
export async function joinFamily(
  db: Database,
  userId: string,
  token: string,
  now = new Date(),
): Promise<JoinResult> {
  const invite = await inviteByToken(db, token);
  const state = stateOf(invite, now);
  if (!invite || state !== "valid") return { ok: false, problem: state };
  const current = await familyFor(db, userId);
  if (current?.householdId === invite.householdId) return { ok: false, problem: "already_member" };
  if (current) return { ok: false, problem: "already_in_family" };
  if (!(await hasRoom(db, invite.householdId, now, invite.id))) {
    return { ok: false, problem: "family_full" };
  }
  // The invite is taken first, in one statement, so two people can't both use one link.
  const taken = await db
    .update(familyInvite)
    .set({ acceptedAt: now, acceptedBy: userId })
    .where(and(eq(familyInvite.id, invite.id), isNull(familyInvite.acceptedAt)))
    .returning({ id: familyInvite.id });
  if (taken.length === 0) return { ok: false, problem: "used" };
  await ensurePersonalHousehold(db, userId);
  await db.insert(member).values({
    id: crypto.randomUUID(),
    organizationId: invite.householdId,
    userId,
    role: "member",
    createdAt: now,
  });
  await pointSessionsAt(db, userId, invite.householdId);
  return { ok: true, householdId: invite.householdId };
}

/**
 * Takes someone out of a family: they're back in their own household (every sign-in pointed at
 * it), with only the recipes they added; the family's devices drop theirs at the next sync, and
 * theirs drop everyone else's (nothing is copied, either way: G1 choice 9).
 */
async function takeOut(db: Database, householdId: string, userId: string) {
  await db
    .delete(member)
    .where(and(eq(member.organizationId, householdId), eq(member.userId, userId)));
  const own = await ensurePersonalHousehold(db, userId);
  await pointSessionsAt(db, userId, own);
  return own;
}

export type ChangeResult<T = object> =
  ({ ok: true } & T) | { ok: false; problem: FamilyChangeProblem };

/** "Leave the family": anyone but its starter, who hands it over or ends it instead. */
export async function leaveFamily(db: Database, userId: string): Promise<ChangeResult> {
  const row = await familyFor(db, userId);
  if (!row) return { ok: false, problem: "not_in_family" };
  if (row.starterUserId === userId) return { ok: false, problem: "starter_cant_leave" };
  await takeOut(db, row.householdId, userId);
  return { ok: true };
}

/** "Remove…": the starter takes someone out; they get an email (routes.ts). */
export async function removeMember(
  db: Database,
  starterId: string,
  userId: string,
): Promise<ChangeResult<{ householdId: string; recipes: number }>> {
  const row = await familyFor(db, starterId);
  if (!row) return { ok: false, problem: "not_in_family" };
  if (row.starterUserId !== starterId) return { ok: false, problem: "not_starter" };
  if (userId === starterId) return { ok: false, problem: "starter_cant_leave" };
  const people = await familyMembers(db, row.householdId);
  if (!people.some((p) => p.userId === userId)) return { ok: false, problem: "not_a_member" };
  const own = await takeOut(db, row.householdId, userId);
  const counts = await recipeCounts(db, [userId]);
  return { ok: true, householdId: own, recipes: counts.get(userId) ?? 0 };
}

/**
 * "Hand the family to someone else": they invite and remove people from now on (and pay, once
 * Fennl has paid plans); the family keeps its Premium (G1 choice 15). The old starter stays, or
 * leaves with their own recipes.
 */
export async function handOver(
  db: Database,
  starterId: string,
  toUserId: string,
  leave: boolean,
): Promise<ChangeResult> {
  const row = await familyFor(db, starterId);
  if (!row) return { ok: false, problem: "not_in_family" };
  if (row.starterUserId !== starterId) return { ok: false, problem: "not_starter" };
  const people = await familyMembers(db, row.householdId);
  if (toUserId === starterId || !people.some((p) => p.userId === toUserId)) {
    return { ok: false, problem: "not_a_member" };
  }
  await db.batch([
    db
      .update(family)
      .set({ starterUserId: toUserId })
      .where(eq(family.householdId, row.householdId)),
    db
      .update(member)
      .set({ role: "owner" })
      .where(and(eq(member.organizationId, row.householdId), eq(member.userId, toUserId))),
    db
      .update(member)
      .set({ role: "member" })
      .where(and(eq(member.organizationId, row.householdId), eq(member.userId, starterId))),
  ]);
  if (leave) await takeOut(db, row.householdId, starterId);
  return { ok: true };
}

/**
 * "End the family": everyone back in their own recipe box with the recipes they added; waiting
 * invites stop working. Answers who else was in it, with how many recipes each keeps, for the
 * emails (routes.ts).
 */
export async function endFamily(
  db: Database,
  starterId: string,
  now = new Date(),
): Promise<ChangeResult<{ others: { userId: string; recipes: number }[] }>> {
  const row = await familyFor(db, starterId);
  if (!row) return { ok: false, problem: "not_in_family" };
  if (row.starterUserId !== starterId) return { ok: false, problem: "not_starter" };
  const people = await familyMembers(db, row.householdId);
  await db
    .update(familyInvite)
    .set({ cancelledAt: now })
    .where(
      and(
        eq(familyInvite.householdId, row.householdId),
        isNull(familyInvite.acceptedAt),
        isNull(familyInvite.cancelledAt),
      ),
    );
  for (const p of people) await takeOut(db, row.householdId, p.userId);
  const others = people.filter((p) => p.userId !== starterId).map((p) => p.userId);
  const counts = await recipeCounts(db, others);
  return { ok: true, others: others.map((id) => ({ userId: id, recipes: counts.get(id) ?? 0 })) };
}

/** A family's people by count, for checks elsewhere. */
export async function memberCount(db: Database, householdId: string): Promise<number> {
  const row = await db
    .select({ count: sql<number>`count(*)` })
    .from(member)
    .where(eq(member.organizationId, householdId))
    .get();
  return row?.count ?? 0;
}
