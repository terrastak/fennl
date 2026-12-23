import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { deviceLabel, isDeviceId } from "../../shared/devices";
import type { PasswordProblem, PasswordStatus } from "../../shared/password";
import { createAuth } from "../auth/auth";
import { database, type Database } from "../db/client";
import { account, device, user } from "../db/schema";
import { signOutOtherDevices } from "../devices/devices";
import { createEmailSender } from "../email/email";
import { passwordChangedEmail } from "../email/templates";
import { householdForSession } from "../household/household";
import { requireHousehold } from "../household/requireHousehold";
import { inBackground } from "./events";
import { clearWrongPasswords, countWrongPassword, passwordWaitUntil } from "./signInLimits";

// Changing your password (U72, owner's choices 2026-12-23): from Settings › Account, and the new
// one that a temporary password from support asks for (phase B7). The one way in: Better Auth's
// own change-password address is closed (worker/index.ts), so none of the steps here is skipped.

export const passwordRoutes = new Hono<{ Bindings: Env }>();

/** The account's password: when it was last changed (or set), and the other ways it signs in. */
passwordRoutes.get("/api/account/password", requireHousehold, async (c) => {
  const { db, userId } = c.var.signedIn;
  const methods = await db
    .select({ provider: account.providerId, changedAt: account.updatedAt })
    .from(account)
    .where(eq(account.userId, userId))
    .all();
  const own = methods.find((m) => m.provider === "credential");
  const status: PasswordStatus = {
    // Better Auth writes this row only when its password is set or changed.
    changedAt: own?.changedAt.toISOString() ?? null,
    others: methods.map((m) => m.provider).filter((p) => p !== "credential"),
  };
  return c.json(status);
});

/** This browser's device: the one it says it is, else the one its sign-in belongs to. */
async function currentDevice(db: Database, userId: string, sessionId: string, said: unknown) {
  if (isDeviceId(said)) return said;
  const row = await db
    .select({ id: device.id })
    .from(device)
    .where(and(eq(device.userId, userId), eq(device.sessionId, sessionId)))
    .get();
  return row?.id ?? "";
}

/**
 * `{currentPassword, newPassword, signOutOthers?, deviceId?}`. Not behind requireHousehold, which
 * refuses until a temporary password has been replaced. Wrong passwords count with those typed on
 * the sign-in page (H1): after 5, a wait. An email then says the password was changed.
 */
passwordRoutes.post("/api/account/password", async (c) => {
  const refuse = (error: PasswordProblem, status: 400 | 401 | 403 | 429) =>
    c.json({ error }, status);
  const auth = await createAuth(c.env, c.req.raw);
  const signedIn = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!signedIn) return refuse("unauthorized", 401);
  if (signedIn.session.impersonatedBy) return refuse("not_while_impersonating", 403);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const { currentPassword, newPassword } = body ?? {};
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return refuse("invalid", 400);
  }
  const db = database(c.env.DB);
  const person = signedIn.user;
  if (await passwordWaitUntil(db, person.email)) return refuse("TOO_MANY_WRONG_PASSWORDS", 429);
  if (currentPassword === newPassword) return refuse("SAME_PASSWORD", 400);
  try {
    await auth.api.changePassword({
      // Better Auth's own way signs this browser out too, for a new sign-in Fennl's device
      // registry wouldn't know; the others are signed out below, as Settings › Devices does.
      body: { currentPassword, newPassword, revokeOtherSessions: false },
      headers: c.req.raw.headers,
    });
  } catch (error) {
    const code = (error as { body?: { code?: string } }).body?.code ?? "FAILED";
    if (code === "INVALID_PASSWORD") await countWrongPassword(db, person.email);
    return refuse(code as PasswordProblem, 400);
  }
  await db.update(user).set({ mustChangePassword: false }).where(eq(user.id, person.id));
  await clearWrongPasswords(db, person.email);
  if (body?.signOutOthers === true) {
    const { id: sessionId, activeOrganizationId } = signedIn.session;
    const { householdId } = await householdForSession(
      db,
      person.id,
      sessionId,
      activeOrganizationId,
    );
    const current = await currentDevice(db, person.id, sessionId, body.deviceId);
    await signOutOtherDevices(db, { userId: person.id, householdId, sessionId }, current);
  }
  await inBackground(
    c,
    createEmailSender(c.env)({
      ...passwordChangedEmail(
        person,
        new Date(),
        deviceLabel(c.req.header("user-agent")),
        `${new URL(c.req.url).origin}/forgot-password`,
      ),
      kind: "password_changed",
      userId: person.id,
    }),
    "Password change notice not sent",
  );
  return c.json({ ok: true });
});
