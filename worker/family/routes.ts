import { Hono } from "hono";
import { normalizeEmail } from "../../shared/email";
import { FAMILY_RULES } from "../../shared/family";
import { appOrigin } from "../admin/accountRoutes";
import { database } from "../db/client";
import { user } from "../db/schema";
import { createEmailSender } from "../email/email";
import { familyInviteEmail } from "../email/templates";
import { requireHousehold, type SignedIn } from "../household/requireHousehold";
import { withinRateLimit } from "../rateLimit";
import { eq } from "drizzle-orm";
import {
  cancelInvite,
  createInvite,
  familyView,
  inviteWorks,
  joinFamily,
  previewInvite,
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
