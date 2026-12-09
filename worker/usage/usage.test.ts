import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RECIPE_SCHEMA_VERSION, emptyRecipeContent } from "../../shared/recipe";
import type { UsagePage } from "../../shared/usage";
import { database } from "../db/client";
import { device, session, user } from "../db/schema";
import { setUpDatabase, signUpConfirmed, type Visitor } from "../test/visitor";
import { saveUsageDay } from "./usage";

// Usage (H4): totals for Records › Usage, never who.

const db = () => database(env.DB);
const DAY = 24 * 60 * 60 * 1000;
let counter = 0;
const email = (label: string) => `usage-${label}-${++counter}@example.com`;

let admin: Visitor;
let adminId: string;

beforeAll(async () => {
  await setUpDatabase();
  admin = await signUpConfirmed(email("admin"), "Brian Admin");
  adminId = (await admin.session())!.user.id;
  await db().update(user).set({ role: "admin" }).where(eq(user.id, adminId));
});

beforeEach(async () => {
  await db()
    .update(session)
    .set({ authMethod: "passkey", createdAt: new Date(), lastActiveAt: new Date() })
    .where(eq(session.userId, adminId));
});

const usage = async (days = 30) =>
  (await (await admin.request(`/api/admin/usage?days=${days}`)).json()) as UsagePage;

describe("Usage", () => {
  it("counts people, new accounts, recipes by how they came in, and features used", async () => {
    const before = await usage();
    const v = await signUpConfirmed(email("person"));
    const deviceId = crypto.randomUUID();
    await v.request("/api/devices/register", { body: { deviceId } });
    // The admin's own device isn't counted.
    await admin.request("/api/devices/register", { body: { deviceId: crypto.randomUUID() } });
    const push = (changes: unknown[]) =>
      v.request("/api/sync/push", {
        body: { deviceId, schemaVersion: RECIPE_SCHEMA_VERSION, sentAt: Date.now(), changes },
      });
    await push([
      {
        kind: "recipe",
        id: crypto.randomUUID(),
        create: { createdAt: new Date().toISOString(), import: null },
        fields: { ...emptyRecipeContent(), title: "Typed" },
        changedAt: Date.now(),
      },
    ]);
    expect(
      (await v.request("/api/usage/features", { body: { counts: { cook: 2, search: 1 } } })).status,
    ).toBe(204);
    expect((await v.request("/api/usage/features", { body: { counts: { nope: 1 } } })).status).toBe(
      400,
    );

    const after = await usage();
    expect(after.people.today - before.people.today).toBe(1);
    expect(after.newAccounts.count - before.newAccounts.count).toBe(1);
    const typed = (p: UsagePage) => p.recipesAdded.find((r) => r.way === "typed")?.count ?? 0;
    expect(typed(after) - typed(before)).toBe(1);
    const cook = (p: UsagePage) => p.features.find((f) => f.feature === "cook")?.count ?? 0;
    expect(cook(after) - cook(before)).toBe(2);
    expect(after.devices.computer).toBeGreaterThan(0);
    // Only for admins.
    expect((await v.request("/api/admin/usage")).status).toBe(403);
  });

  it("saves yesterday's totals once the day is over, for the chart", async () => {
    const v = await signUpConfirmed(email("chart"));
    const userId = (await v.session())!.user.id;
    const deviceId = crypto.randomUUID();
    await v.request("/api/devices/register", { body: { deviceId } });
    const now = Date.now();
    const yesterday = now - (now % DAY) - DAY / 2;
    await db()
      .update(device)
      .set({ lastSeenAt: new Date(yesterday) })
      .where(eq(device.userId, userId));
    expect(await saveUsageDay(db(), now)).toBe(true);
    expect(await saveUsageDay(db(), now)).toBe(false);
    const page = await usage();
    const day = new Date(yesterday).toISOString().slice(0, 10);
    expect(page.daily.find((d) => d.day === day)?.people).toBeGreaterThan(0);
  });
});
