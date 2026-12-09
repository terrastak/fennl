import { Hono } from "hono";
import { normalizeEmail } from "../../shared/email";
import { FAMILY_RULES, type FamilyChangeProblem } from "../../shared/family";
import { appOrigin } from "../admin/accountRoutes";
import { database, type Database } from "../db/client";
import { image, user } from "../db/schema";
import { createEmailSender, type EmailContent } from "../email/email";
import {
  familyEndedEmail,
  familyHandedOverEmail,
  familyInviteEmail,
  familyRemovedEmail,
  type AfterFamily,
} from "../email/templates";
import { requireHousehold, type SignedIn } from "../household/requireHousehold";
import { withinRateLimit } from "../rateLimit";
import { and, eq, isNull } from "drizzle-orm";
import {
  cancelInvite,
  createInvite,
  endFamily,
  familyView,
  handOver,
  inviteWorks,
  joinFamily,
  leaveFamily,
  ownPremium,
  previewInvite,
  removeMember,
  renewInvite,
} from "./family";
import { familyInviteCookie } from "./signUp";

// Families (G1, owner's choices 2026-12-09): Settings › Family, the invite email and the join page.

export const familyRoutes = new Hono<{ Bindings: Env; Variables: { signedIn: SignedIn } }>();

const DAY = 24 * 60 * 60 * 1000;
const PREVIEWS = { max: 30, windowMs: 10 * 60 * 1000 };

function joinUrl(env: Env, request: Request, token: string): string {
  return `${appOrigin(env, request)}/join/${encodeURIComponent(token)}`;
}

async function sendInvite(
  env: Env,
  request: Request,
  signedIn: SignedIn,
  email: string,
  token: string,
): Promise<boolean> {
  if (!email) return false;
  const inviter = await signedIn.db
    .select({ name: user.name })
    .from(user)
    .where(eq(user.id, signedIn.userId))
    .get();
  try {
    await createEmailSender(env)({
      ...familyInviteEmail(
        email,
        inviter?.name ?? "",
        joinUrl(env, request, token),
        FAMILY_RULES.inviteDays,
      ),
      kind: "family_invite",
      userId: signedIn.userId,
    });
    return true;
  } catch (error) {
    console.error("Family invite email not sent", error);
    return false;
  }
}

familyRoutes.get("/api/family", requireHousehold, async (c) => {
  const { db, userId } = c.var.signedIn;
  return c.json(await familyView(db, userId));
});

/**
 * "Send invite" (with an address) or "copy an invite link" (without one). The family is made with
 * its first invite, for someone with Family Premium. Answers the link, to copy.
 */
familyRoutes.post("/api/family/invites", requireHousehold, async (c) => {
  const signedIn = c.var.signedIn;
  if (signedIn.impersonating) return c.json({ error: "not_while_impersonating" }, 403);
  const body = await c.req.json<{ email?: unknown }>().catch(() => ({ email: undefined }));
  let email = "";
  if (body.email !== undefined && body.email !== "") {
    const normal = normalizeEmail(body.email);
    if (!normal) return c.json({ error: "invalid_email" }, 400);
    email = normal;
  }
  if (
    !(await withinRateLimit(signedIn.db, `family-invite:${signedIn.userId}`, {
      max: FAMILY_RULES.invitesPerDay,
      windowMs: DAY,
    }))
  ) {
    return c.json({ error: "rate_limited" }, 429);
  }
  const result = await createInvite(signedIn.db, signedIn.userId, email);
  if (!result.ok)
    return c.json({ error: result.problem }, result.problem === "family_full" ? 409 : 403);
  const emailed = await sendInvite(c.env, c.req.raw, signedIn, email, result.token);
  return c.json(
    {
      id: result.id,
      link: joinUrl(c.env, c.req.raw, result.token),
      expiresAt: result.expiresAt.getTime(),
      emailed,
    },
    201,
  );
});

/** "Send again": a fresh link and another 7 days; emailed again when it has an address. */
familyRoutes.post("/api/family/invites/:id/renew", requireHousehold, async (c) => {
  const signedIn = c.var.signedIn;
  if (signedIn.impersonating) return c.json({ error: "not_while_impersonating" }, 403);
  if (
    !(await withinRateLimit(signedIn.db, `family-invite:${signedIn.userId}`, {
      max: FAMILY_RULES.invitesPerDay,
      windowMs: DAY,
    }))
  ) {
    return c.json({ error: "rate_limited" }, 429);
  }
  const renewed = await renewInvite(signedIn.db, signedIn.userId, c.req.param("id"));
  if (!renewed) return c.json({ error: "not_found" }, 404);
  if ("problem" in renewed) return c.json({ error: renewed.problem }, 409);
  const emailed = await sendInvite(c.env, c.req.raw, signedIn, renewed.email, renewed.token);
  return c.json({
    link: joinUrl(c.env, c.req.raw, renewed.token),
    expiresAt: renewed.expiresAt.getTime(),
    emailed,
  });
});

/** "Cancel invite": the link stops working. No email (owner's choice 2026-12-09). */
familyRoutes.post("/api/family/invites/:id/cancel", requireHousehold, async (c) => {
  const { db, userId } = c.var.signedIn;
  if (!(await cancelInvite(db, userId, c.req.param("id")))) {
    return c.json({ error: "not_found" }, 404);
  }
  return c.body(null, 204);
});

/** What the join page shows, signed in or not: who invited them and who's in the family. */
familyRoutes.get("/api/family/join/:token", async (c) => {
  const db = database(c.env.DB);
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  if (!(await withinRateLimit(db, `family-join-preview:${ip}`, PREVIEWS))) {
    return c.json({ error: "rate_limited" }, 429);
  }
  return c.json(await previewInvite(db, c.req.param("token")));
});

/** "Join the family". */
familyRoutes.post("/api/family/join", requireHousehold, async (c) => {
  const signedIn = c.var.signedIn;
  if (signedIn.impersonating) return c.json({ error: "not_while_impersonating" }, 403);
  const body = await c.req.json<{ token?: unknown }>().catch(() => ({ token: undefined }));
  if (typeof body.token !== "string") return c.json({ error: "not_found" }, 400);
  const result = await joinFamily(signedIn.db, signedIn.userId, body.token);
  if (!result.ok) return c.json({ error: result.problem }, 409);
  return c.json({ householdId: result.householdId });
});

/**
 * Someone with no account opens a join link during the invite-only beta: the invite is enough to
 * make one (owner's choice 2026-12-09). Kept in a short-lived cookie for Better Auth's sign-up
 * hook, which checks it again (worker/family/signUp.ts).
 */
familyRoutes.post("/api/sign-up/family-invite", async (c) => {
  const db = database(c.env.DB);
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  if (!(await withinRateLimit(db, `family-join-preview:${ip}`, PREVIEWS))) {
    return c.json({ error: "rate_limited" }, 429);
  }
  const body = await c.req.json<{ token?: unknown }>().catch(() => ({ token: undefined }));
  if (typeof body.token !== "string" || !(await inviteWorks(db, body.token))) {
    return c.json({ error: "not_found" }, 400);
  }
  c.header("set-cookie", familyInviteCookie(body.token, new URL(c.req.url).protocol === "https:"));
  return c.json({ ok: true });
});

const CHANGES = { max: 30, windowMs: 60 * 60 * 1000 };
const STATUS: Record<FamilyChangeProblem, 400 | 403 | 404 | 409 | 429> = {
  not_in_family: 404,
  not_starter: 403,
  starter_cant_leave: 409,
  not_a_member: 404,
  rate_limited: 429,
  not_while_impersonating: 403,
};

/** Leaving, removing, handing over and ending: never while an admin acts as someone (CLAUDE.md). */
async function allowedChange(signedIn: SignedIn): Promise<FamilyChangeProblem | null> {
  if (signedIn.impersonating) return "not_while_impersonating";
  if (!(await withinRateLimit(signedIn.db, `family-change:${signedIn.userId}`, CHANGES))) {
    return "rate_limited";
  }
  return null;
}

/**
 * What someone back in their own recipe box has (G1 part 4): their own Premium again, or Free,
 * with their photos kept 90 days when they have any (the hourly photo job starts that).
 */
async function afterFamily(db: Database, userId: string, now = new Date()): Promise<AfterFamily> {
  const own = await ownPremium(db, userId, now);
  if (own) return { kind: "premium", until: own.until === null ? null : new Date(own.until) };
  const photos = await db
    .select({ hash: image.hash })
    .from(image)
    .where(and(eq(image.ownerUserId, userId), isNull(image.deletedAt)))
    .get();
  return { kind: "free", photosUntil: photos ? new Date(now.getTime() + 90 * DAY) : null };
}

async function personOf(db: Database, userId: string) {
  return db
    .select({ name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .get();
}

async function sendFamilyEmail(
  env: Env,
  kind: "family_removed" | "family_ended" | "family_handed_over",
  userId: string,
  content: EmailContent,
) {
  try {
    await createEmailSender(env)({ ...content, kind, userId });
  } catch (error) {
    console.error("Family email not sent", kind, error);
  }
}

/** "Leave the family": anyone but its starter. Those staying see a short notice (the app). */
familyRoutes.post("/api/family/leave", requireHousehold, async (c) => {
  const signedIn = c.var.signedIn;
  const refused = await allowedChange(signedIn);
  if (refused) return c.json({ error: refused }, STATUS[refused]);
  const result = await leaveFamily(signedIn.db, signedIn.userId);
  if (!result.ok) return c.json({ error: result.problem }, STATUS[result.problem]);
  return c.body(null, 204);
});

/** "Remove…": the starter takes someone out, who gets an email (G1 choice 11). */
familyRoutes.post("/api/family/members/:userId/remove", requireHousehold, async (c) => {
  const signedIn = c.var.signedIn;
  const refused = await allowedChange(signedIn);
  if (refused) return c.json({ error: refused }, STATUS[refused]);
  const removedId = c.req.param("userId");
  const result = await removeMember(signedIn.db, signedIn.userId, removedId);
  if (!result.ok) return c.json({ error: result.problem }, STATUS[result.problem]);
  const [starter, removed] = await Promise.all([
    personOf(signedIn.db, signedIn.userId),
    personOf(signedIn.db, removedId),
  ]);
  if (removed) {
    await sendFamilyEmail(
      c.env,
      "family_removed",
      removedId,
      familyRemovedEmail(
        removed.email,
        starter?.name ?? "",
        result.recipes,
        await afterFamily(signedIn.db, removedId),
        appOrigin(c.env, c.req.raw),
      ),
    );
  }
  return c.body(null, 204);
});

/** "Hand the family to someone else" (`{to, leave}`): they get an email (G1 choice 15). */
familyRoutes.post("/api/family/hand-over", requireHousehold, async (c) => {
  const signedIn = c.var.signedIn;
  const refused = await allowedChange(signedIn);
  if (refused) return c.json({ error: refused }, STATUS[refused]);
  const body = await c.req
    .json<{ to?: unknown; leave?: unknown }>()
    .catch(() => ({ to: undefined, leave: undefined }));
  if (typeof body.to !== "string" || typeof body.leave !== "boolean") {
    return c.json({ error: "not_a_member" }, 400);
  }
  const result = await handOver(signedIn.db, signedIn.userId, body.to, body.leave);
  if (!result.ok) return c.json({ error: result.problem }, STATUS[result.problem]);
  const [starter, taker] = await Promise.all([
    personOf(signedIn.db, signedIn.userId),
    personOf(signedIn.db, body.to),
  ]);
  if (taker) {
    await sendFamilyEmail(
      c.env,
      "family_handed_over",
      body.to,
      familyHandedOverEmail(
        taker.email,
        starter?.name ?? "",
        body.leave,
        `${appOrigin(c.env, c.req.raw)}/settings/family`,
      ),
    );
  }
  return c.body(null, 204);
});

/** "End the family": everyone else gets an email (G1 choice 16). */
familyRoutes.post("/api/family/end", requireHousehold, async (c) => {
  const signedIn = c.var.signedIn;
  const refused = await allowedChange(signedIn);
  if (refused) return c.json({ error: refused }, STATUS[refused]);
  const result = await endFamily(signedIn.db, signedIn.userId);
  if (!result.ok) return c.json({ error: result.problem }, STATUS[result.problem]);
  const starter = await personOf(signedIn.db, signedIn.userId);
  for (const other of result.others) {
    const person = await personOf(signedIn.db, other.userId);
    if (!person) continue;
    await sendFamilyEmail(
      c.env,
      "family_ended",
      other.userId,
      familyEndedEmail(
        person.email,
        starter?.name ?? "",
        other.recipes,
        await afterFamily(signedIn.db, other.userId),
        appOrigin(c.env, c.req.raw),
      ),
    );
  }
  return c.body(null, 204);
});
