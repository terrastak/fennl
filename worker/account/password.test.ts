import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import type { PasswordStatus } from "../../shared/password";
import { database } from "../db/client";
import { account, device } from "../db/schema";
import { devOutbox } from "../email/outbox";
import { PASSWORD, setUpDatabase, signUpConfirmed, visitor } from "../test/visitor";
import { SIGN_IN_LIMITS } from "./signInLimits";

// Changing your password from Settings (U72, owner's choices 2026-12-23).

const NEW = "lemon-tart-42";
let counter = 0;
const address = () => `password-${++counter}@example.com`;

beforeAll(async () => {
  await setUpDatabase();
});

type Visitor = ReturnType<typeof visitor>;
const change = (v: Visitor, body: Record<string, unknown>, headers = {}) =>
  v.request("/api/account/password", { body, headers });
const signIn = async (email: string, password: string) => {
  const v = visitor();
  return { v, res: await v.request("/api/auth/sign-in/email", { body: { email, password } }) };
};

it("changes the password, signs out the other devices when asked, and says so by email", async () => {
  const email = address();
  const v = await signUpConfirmed(email);
  const mine = "this-browser-000001";
  await v.request("/api/devices/register", { body: { deviceId: mine } });
  const { v: other } = await signIn(email, PASSWORD);
  expect(await other.session()).not.toBeNull();

  // Set long ago, so the change shows.
  const { user } = (await v.session()) as { user: { id: string } };
  const db = database(env.DB);
  const old = new Date("2026-10-03T12:00:00Z");
  await db.update(account).set({ updatedAt: old }).where(eq(account.userId, user.id));
  const status = async () =>
    (await (await v.request("/api/account/password")).json()) as PasswordStatus;
  expect(await status()).toEqual({ changedAt: old.toISOString(), others: [] });

  // Left alone unless asked for.
  const chrome =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/150.0 Safari/537.36";
  expect((await change(v, { currentPassword: PASSWORD, newPassword: NEW })).status).toBe(200);
  expect(await other.session()).not.toBeNull();
  const res = await change(
    v,
    { currentPassword: NEW, newPassword: "plum-crumble-7", signOutOthers: true, deviceId: mine },
    { "user-agent": chrome },
  );
  expect(res.status).toBe(200);
  expect(await other.session()).toBeNull();
  // This browser stays signed in, and stays the same device.
  expect((await v.request("/api/household")).status).toBe(200);
  const here = await db.select().from(device).where(eq(device.id, mine)).get();
  expect(here?.revokedAt).toBeNull();
  expect(Date.parse((await status()).changedAt!)).toBeGreaterThan(old.getTime());

  const [notice] = devOutbox.list(email);
  expect(notice?.subject).toBe("Your Fennl password was changed");
  expect(notice?.text).toMatch(/was changed on \w+ \d+, \d{4}, from Chrome on /);
  expect(notice?.text).toContain("/forgot-password");
  expect(notice?.text).not.toContain("plum-crumble-7");
  expect((await signIn(email, PASSWORD)).res.status).toBe(401);
  expect((await signIn(email, "plum-crumble-7")).res.status).toBe(200);
});

it("says what's wrong, and waits after 5 wrong tries, as signing in does", async () => {
  const email = address();
  const v = await signUpConfirmed(email);
  const emails = devOutbox.list(email).length;
  const problem = async (body: Record<string, unknown>) => (await change(v, body)).json();
  expect(await problem({ currentPassword: PASSWORD, newPassword: "short" })).toEqual({
    error: "PASSWORD_TOO_SHORT",
  });
  expect(await problem({ currentPassword: PASSWORD, newPassword: PASSWORD })).toEqual({
    error: "SAME_PASSWORD",
  });
  for (let i = 0; i < SIGN_IN_LIMITS.wrongPasswords; i++) {
    expect(await problem({ currentPassword: "not it", newPassword: NEW })).toEqual({
      error: "INVALID_PASSWORD",
    });
  }
  const waiting = await change(v, { currentPassword: PASSWORD, newPassword: NEW });
  expect(waiting.status).toBe(429);
  expect(await waiting.json()).toEqual({ error: "TOO_MANY_WRONG_PASSWORDS" });
  expect((await signIn(email, PASSWORD)).res.status).toBe(429);
  expect(devOutbox.list(email)).toHaveLength(emails);
});

it("needs a sign-in, and Better Auth's own address for it is closed", async () => {
  const body = { currentPassword: PASSWORD, newPassword: NEW };
  expect((await change(visitor(), body)).status).toBe(401);
  const v = await signUpConfirmed(address());
  expect((await v.request("/api/auth/change-password", { body })).status).toBe(404);
});
