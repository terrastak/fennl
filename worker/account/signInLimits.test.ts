import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { RECIPE_SCHEMA_VERSION } from "../../shared/recipe";
import { SYNC_RULES } from "../../shared/sync";
import { database } from "../db/client";
import { rateLimit } from "../db/schema";
import { householdEntitlements } from "../entitlements/entitlements";
import { devOutbox } from "../email/outbox";
import { EXPORTS_PER_HOUR } from "../export/export";
import { householdOf, PASSWORD, setUpDatabase, signUpConfirmed, visitor } from "../test/visitor";
import { SIGN_IN_LIMITS } from "./signInLimits";

// H1 (owner's choices 2026-12-09): limits by the address typed, the whole-library download, sync
// requests by device, and 6 devices on Premium.

const db = () => database(env.DB);
let counter = 0;
const email = (label: string) => `limits-${label}-${++counter}@example.com`;

beforeAll(async () => {
  await setUpDatabase();
});

const signIn = (address: string, password: string) =>
  // A new connection each time: the per-connection limit never comes into it.
  visitor().request("/api/auth/sign-in/email", { body: { email: address, password } });

describe("wrong passwords for one address", () => {
  it("make it wait 15 minutes after 5, from any connection, and say so", async () => {
    const address = email("wrong");
    await signUpConfirmed(address);
    for (let i = 0; i < SIGN_IN_LIMITS.wrongPasswords; i++) {
      expect((await signIn(address, "not the password")).status).toBe(401);
    }
    const refused = await signIn(address, PASSWORD);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ code: "TOO_MANY_WRONG_PASSWORDS" });
    // An address no account has is treated the same, so the answer gives nothing away.
    const nobody = email("nobody");
    for (let i = 0; i < SIGN_IN_LIMITS.wrongPasswords; i++) await signIn(nobody, "guess");
    expect((await signIn(nobody, "guess")).status).toBe(429);
  });

  it("start again after a good sign-in, and after the wait", async () => {
    const address = email("reset");
    await signUpConfirmed(address);
    for (let i = 0; i < SIGN_IN_LIMITS.wrongPasswords - 1; i++) await signIn(address, "nope");
    expect((await signIn(address, PASSWORD)).status).toBe(200);
    for (let i = 0; i < SIGN_IN_LIMITS.wrongPasswords - 1; i++) await signIn(address, "nope");
    expect((await signIn(address, PASSWORD)).status).toBe(200);

    for (let i = 0; i < SIGN_IN_LIMITS.wrongPasswords; i++) await signIn(address, "nope");
    expect((await signIn(address, PASSWORD)).status).toBe(429);
    // The wait passes.
    await db()
      .update(rateLimit)
      .set({ lastRequest: Date.now() - SIGN_IN_LIMITS.waitMs - 1000 })
      .where(eq(rateLimit.key, `fennl:wrong-password:${address}`));
    expect((await signIn(address, PASSWORD)).status).toBe(200);
  });
});

describe("password reset emails", () => {
  it("go to one address at most 5 times an hour, the answer the same either way", async () => {
    const address = email("resets");
    await signUpConfirmed(address);
    const sent = () => devOutbox.list(address).length;
    const before = sent();
    for (let i = 0; i < SIGN_IN_LIMITS.resetEmailsPerHour + 2; i++) {
      const res = await visitor().request("/api/auth/request-password-reset", {
        body: { email: address, redirectTo: "/reset-password" },
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ status: true });
    }
    expect(sent() - before).toBe(SIGN_IN_LIMITS.resetEmailsPerHour);
  });
});

describe("downloads and sync", () => {
  it("allow 10 whole-library downloads an hour", async () => {
    const v = await signUpConfirmed(email("export"));
    const userId = (await v.session())!.user.id;
    await db()
      .insert(rateLimit)
      .values({
        id: crypto.randomUUID(),
        key: `fennl:export:${userId}`,
        count: EXPORTS_PER_HOUR,
        lastRequest: Date.now(),
      });
    expect((await v.request("/api/export?photos=0")).status).toBe(429);
  });

  it("refuse a device's pushes and pulls past 600 a minute", async () => {
    const v = await signUpConfirmed(email("sync"));
    const userId = (await v.session())!.user.id;
    const deviceId = crypto.randomUUID();
    expect((await v.request("/api/devices/register", { body: { deviceId } })).status).toBe(200);
    const pull = () =>
      v.request(
        `/api/sync/pull?deviceId=${deviceId}&schemaVersion=${RECIPE_SCHEMA_VERSION}&since=`,
      );
    expect((await pull()).status).toBe(200);
    await db()
      .update(rateLimit)
      .set({ count: SYNC_RULES.requestsPerMinute })
      .where(eq(rateLimit.key, `fennl:sync-pull:${userId}:${deviceId}`));
    const refused = await pull();
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "too_many_requests" });
  });
});

describe("devices", () => {
  it("6 for each person on Premium, 1 on Free", async () => {
    const v = await signUpConfirmed(email("devices"));
    const plan = await householdEntitlements(db(), await householdOf(v));
    expect(plan.max_devices).toBe(1);
    const rows = await db()
      .$client.prepare(
        `select tier, value from plan_limits where key = 'max_devices' order by tier`,
      )
      .all<{ tier: string; value: number }>();
    expect(Object.fromEntries(rows.results.map((r) => [r.tier, r.value]))).toMatchObject({
      free: 1,
      individual: 6,
      household: 6,
    });
  });
});
