import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import {
  ACCOUNT_DELETION,
  type DeletionRefusal,
  type DeletionScheduled,
} from "../../shared/accountDeletion";
import { appOrigin } from "../admin/accountRoutes";
import { createAuth } from "../auth/auth";
import { account, session, user } from "../db/schema";
import { createEmailSender } from "../email/email";
import { accountDeletionEmail } from "../email/templates";
import { requireHousehold, type SignedIn } from "../household/requireHousehold";
import { withinRateLimit } from "../rateLimit";
import { requestDeletion } from "./deletion";

// POST /api/account/delete (H2 part 2, owner's choices 2026-12-09): "Delete account" in
// Settings › Account. Confirmed with the password, or, for an account that signs in only with
// Google or Apple, a sign-in from the last few minutes. The account then waits 7 days (an email
// says so, with a way to sign in and keep it). Refused while an admin acts as the person.

export const deletionRoutes = new Hono<{ Bindings: Env; Variables: { signedIn: SignedIn } }>();

const TRIES = { max: 10, windowMs: 60 * 60 * 1000 };

deletionRoutes.post("/api/account/delete", requireHousehold, async (c) => {
  const { db, userId, sessionId, impersonating } = c.var.signedIn;
  const refuse = (error: DeletionRefusal | "rate_limited", status: 400 | 403 | 409 | 429) =>
    c.json({ error }, status);
  if (impersonating) return refuse("not_while_impersonating", 403);
  if (!(await withinRateLimit(db, `account-delete:${userId}`, TRIES))) {
    return refuse("rate_limited", 429);
  }
  const body = await c.req.json<{ password?: unknown }>().catch(() => ({ password: undefined }));
  const hasPassword = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
    .get();
  if (hasPassword) {
    if (typeof body.password !== "string" || body.password === "") {
      return refuse("wrong_password", 403);
    }
    const auth = await createAuth(c.env, c.req.raw);
    const ok = await auth.api
      .verifyPassword({ body: { password: body.password }, headers: c.req.raw.headers })
      .then(() => true)
      .catch(() => false);
    if (!ok) return refuse("wrong_password", 403);
  } else {
    const current = await db
      .select({ createdAt: session.createdAt })
      .from(session)
      .where(eq(session.id, sessionId))
      .get();
    const fresh = Date.now() - ACCOUNT_DELETION.freshSignInMinutes * 60 * 1000;
    if (!current || current.createdAt.getTime() < fresh) return refuse("sign_in_again", 403);
  }

  const person = await db.select({ email: user.email }).from(user).where(eq(user.id, userId)).get();
  const result = await requestDeletion(db, userId);
  if (!result.ok) return refuse(result.problem, 409);
  if (person) {
    await createEmailSender(c.env)({
      ...accountDeletionEmail(
        person.email,
        result.deleteAfter,
        `${appOrigin(c.env, c.req.raw)}/sign-in`,
      ),
      kind: "account_deletion",
      userId,
    }).catch((error: unknown) => console.error("Account deletion email not sent", error));
  }
  const answer: DeletionScheduled = { deleteAfter: result.deleteAfter.toISOString() };
  return c.json(answer);
});
