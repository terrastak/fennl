import { env } from "cloudflare:test";
import { desc, eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { GapReason } from "../../shared/readingGaps";
import type { GapList, ReadingGapsView } from "../../shared/readingRecord";
import { database } from "../db/client";
import { adminAuditLog, rateLimit, readingGap, readingGapFixed, session, user } from "../db/schema";
import { setUpDatabase, signUpConfirmed, visitor, type Visitor } from "../test/visitor";
import { recordReadingGaps, removeOldReadingGaps } from "./record";

// The record of what Fennl can't read (U28, owner's choice 7 of part 2).

const db = () => database(env.DB);
let counter = 0;
const email = (label: string) => `${label}-${++counter}@example.com`;
const DAY = 24 * 60 * 60 * 1000;
const gap = (wording: string, list: GapList = "directions", reason: GapReason = "number-form") => ({
  wording,
  reason,
  list,
});

let admin: Visitor;
let adminId: string;
let cook: Visitor;

beforeAll(async () => {
  await setUpDatabase();
  admin = await signUpConfirmed(email("admin"), "Brian Admin");
  adminId = (await admin.session())!.user.id;
  await db().update(user).set({ role: "admin" }).where(eq(user.id, adminId));
  cook = await signUpConfirmed(email("cook"), "Dana Ortiz");
});

beforeEach(async () => {
  await db().delete(readingGap);
  await db().delete(readingGapFixed);
  await db()
    .update(session)
    .set({ authMethod: "passkey", createdAt: new Date(), lastActiveAt: new Date() })
    .where(eq(session.userId, adminId));
});

const report = (v: Visitor, body: unknown) =>
  v.request("/api/reading-gaps", { body }).then((res) => res.status);

describe("POST /api/reading-gaps", () => {
  it("keeps the wordings with their pattern and day, and nothing about who sent them", async () => {
    expect(
      await report(cook, {
        release: "abc1234",
        gaps: [gap("Boil hard for 1:30."), gap("2 ladles stock", "ingredients", "unit-unknown")],
      }),
    ).toBe(204);
    const rows = await db().select().from(readingGap).orderBy(readingGap.wording).all();
    const today = new Date().toISOString().slice(0, 10);
    expect(rows).toEqual([
      {
        day: today,
        wording: "2 ladles stock",
        pattern: "N ladles stock",
        reason: "unit-unknown",
        list: "ingredients",
        release: "abc1234",
        count: 1,
      },
      {
        day: today,
        wording: "Boil hard for 1:30.",
        pattern: "boil hard for N:N.",
        reason: "number-form",
        list: "directions",
        release: "abc1234",
        count: 1,
      },
    ]);
    // The table has no column that could say who, which household or which recipe.
    const columns = await db().all<{ name: string }>(sql`pragma table_info(reading_gap)`);
    expect(columns.map((c) => c.name).sort()).toEqual(
      ["count", "day", "list", "pattern", "reason", "release", "wording"].sort(),
    );
  });

  it("counts a wording sent again, once a call", async () => {
    const body = {
      release: "abc1234",
      gaps: [gap("Boil hard for 1:30."), gap("Boil hard for 1:30.")],
    };
    expect(await report(cook, body)).toBe(204);
    expect(await report(cook, body)).toBe(204);
    const rows = await db().select().from(readingGap).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.count).toBe(2);
  });

  it("refuses a report out of shape", async () => {
    expect(await report(cook, { release: "abc1234", gaps: [] })).toBe(400);
    expect(
      await report(cook, { release: "abc1234", gaps: Array(51).fill(gap("Boil for 1:30")) }),
    ).toBe(400);
    expect(await report(cook, { release: "abc1234", gaps: [gap("x".repeat(61))] })).toBe(400);
    expect(
      await report(cook, { release: "abc1234", gaps: [{ ...gap("Boil"), list: "notes" }] }),
    ).toBe(400);
    expect(await db().select().from(readingGap).all()).toHaveLength(0);
  });

  it("drops reports past the day's cap, still answering 204", async () => {
    const cookId = (await cook.session())!.user.id;
    const key = `fennl:reading-gaps-day:${cookId}`;
    await db()
      .insert(rateLimit)
      .values({ id: crypto.randomUUID(), key, count: 200, lastRequest: Date.now() })
      .onConflictDoUpdate({ target: rateLimit.key, set: { count: 200, lastRequest: Date.now() } });
    try {
      expect(await report(cook, { release: "abc1234", gaps: [gap("Boil for 1:30")] })).toBe(204);
      expect(await db().select().from(readingGap).all()).toHaveLength(0);
    } finally {
      await db().delete(rateLimit).where(eq(rateLimit.key, key));
    }
  });

  it("needs a signed-in person", async () => {
    expect(await report(visitor(), { release: "abc1234", gaps: [gap("Boil for 1:30")] })).toBe(401);
  });

  it("keeps nothing while an admin acts as the person", async () => {
    const sessionId = (await cook.session())!.session.id;
    await db().update(session).set({ impersonatedBy: adminId }).where(eq(session.id, sessionId));
    try {
      expect(await report(cook, { release: "abc1234", gaps: [gap("Boil for 1:30")] })).toBe(204);
    } finally {
      await db().update(session).set({ impersonatedBy: null }).where(eq(session.id, sessionId));
    }
    expect(await db().select().from(readingGap).all()).toHaveLength(0);
    const logged = await db()
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.action, "impersonation.change"))
      .all();
    expect(logged.filter((r) => r.details?.includes("reading-gaps"))).toHaveLength(0);
  });
});

describe("after a year", () => {
  it("removes records over a year old, and fixed marks with no records left", async () => {
    const now = Date.parse("2026-11-30T12:00:00Z");
    await recordReadingGaps(db(), [gap("Boil for 1:30")], "old", now - 366 * DAY);
    await recordReadingGaps(db(), [gap("Bake for 2:15")], "new", now - 364 * DAY);
    await db()
      .insert(readingGapFixed)
      .values([
        { pattern: "boil for N:N", fixedAt: new Date(now - 300 * DAY), release: "x" },
        { pattern: "bake for N:N", fixedAt: new Date(now - 300 * DAY), release: "x" },
      ]);
    expect(await removeOldReadingGaps(db(), now)).toBe(1);
    expect((await db().select().from(readingGap).all()).map((r) => r.wording)).toEqual([
      "Bake for 2:15",
    ]);
    expect((await db().select().from(readingGapFixed).all()).map((r) => r.pattern)).toEqual([
      "bake for N:N",
    ]);
  });
});

describe("the admin console's list", () => {
  const list = (query = "") =>
    admin.request(`/api/admin/reading-gaps${query}`).then(async (res) => ({
      status: res.status,
      body: (await res.json()) as ReadingGapsView,
    }));

  it("groups wordings by pattern, the most seen first, within the period", async () => {
    const now = Date.now();
    await recordReadingGaps(db(), [gap("cook for 1:30 then")], "aaa1111", now);
    await recordReadingGaps(db(), [gap("cook for 2:45 then")], "aaa1111", now);
    await recordReadingGaps(db(), [gap("cook for 2:45 then")], "bbb2222", now);
    await recordReadingGaps(
      db(),
      [gap("2 ladles", "ingredients", "unit-unknown")],
      "aaa1111",
      now - 100 * DAY,
    );
    const { status, body } = await list();
    expect(status).toBe(200);
    expect(body.groups.map((g) => [g.pattern, g.count])).toEqual([
      ["cook for N:N then", 3],
      ["N ladles", 1],
    ]);
    const first = body.groups[0]!;
    expect(first.examples).toEqual(["cook for 2:45 then", "cook for 1:30 then"]);
    expect(first.reasons).toEqual(["number-form"]);
    expect(first.lists).toEqual(["directions"]);
    expect(first.releases.sort()).toEqual(["aaa1111", "bbb2222"]);
    expect(first.fixed).toBeNull();
    expect((await list("?days=30")).body.groups.map((g) => g.pattern)).toEqual([
      "cook for N:N then",
    ]);
  });

  it("is for admins only", async () => {
    expect((await cook.request("/api/admin/reading-gaps")).status).toBe(403);
  });

  it("marks a pattern fixed, logged without its words, and takes it back", async () => {
    await recordReadingGaps(db(), [gap("Boil hard for 1:30.")], "aaa1111");
    const mark = (method: string, pattern: string) =>
      admin.request("/api/admin/reading-gaps/fixed", { method, body: { pattern } });
    expect((await mark("POST", "nothing like it")).status).toBe(404);
    const res = await mark("POST", "boil hard for N:N.");
    expect(res.status).toBe(200);
    const view = (await res.json()) as ReadingGapsView;
    expect(view.groups[0]!.fixed).not.toBeNull();
    expect(view.groups[0]!.backAfterFix).toBe(false);
    const [logged] = await db()
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.action, "reading_gap.fixed"))
      .orderBy(desc(adminAuditLog.createdAt))
      .all();
    expect(logged!.adminUserId).toBe(adminId);
    expect(logged!.details).not.toContain("boil");

    expect((await mark("DELETE", "boil hard for N:N.")).status).toBe(200);
    expect(await db().select().from(readingGapFixed).all()).toHaveLength(0);
    expect((await mark("DELETE", "boil hard for N:N.")).status).toBe(404);
  });

  it("says back after a fix only for a release that hadn't sent it before", async () => {
    const now = Date.now();
    const pattern = "boil hard for N:N.";
    await recordReadingGaps(db(), [gap("Boil hard for 1:30.")], "old1111", now - 5 * DAY);
    await db()
      .insert(readingGapFixed)
      .values({ pattern, fixedAt: new Date(now - 3 * DAY), release: "fix2222" });
    // A device still on the old release: not back.
    await recordReadingGaps(db(), [gap("Boil hard for 2:30.")], "old1111", now - DAY);
    expect((await list()).body.groups[0]!.backAfterFix).toBe(false);
    // A release from after the fix: back.
    await recordReadingGaps(db(), [gap("Boil hard for 2:30.")], "new3333", now);
    const [group] = (await list()).body.groups;
    expect(group!.backAfterFix).toBe(true);
    expect(group!.fixed?.release).toBe("fix2222");
  });

  it("says back after a fix for the fix's own release, even when it sent it on the mark's day", async () => {
    const now = Date.now();
    const pattern = "boil hard for N:N.";
    await db()
      .insert(readingGapFixed)
      .values({ pattern, fixedAt: new Date(now - 2 * DAY), release: "fix2222" });
    // Same day as the mark: not yet counted (a day can't tell before from after).
    await recordReadingGaps(db(), [gap("Boil hard for 1:30.")], "fix2222", now - 2 * DAY);
    await recordReadingGaps(db(), [gap("Boil hard for 1:30.")], "old1111", now - 2 * DAY);
    expect((await list()).body.groups[0]!.backAfterFix).toBe(false);
    // An old release the next day: still not back.
    await recordReadingGaps(db(), [gap("Boil hard for 1:30.")], "old1111", now - DAY);
    expect((await list()).body.groups[0]!.backAfterFix).toBe(false);
    // The fix's own release the next day: back.
    await recordReadingGaps(db(), [gap("Boil hard for 1:30.")], "fix2222", now);
    expect((await list()).body.groups[0]!.backAfterFix).toBe(true);
  });

  it("lists patterns fixed and not back last", async () => {
    await recordReadingGaps(db(), [gap("Boil hard for 1:30.")], "aaa1111");
    await recordReadingGaps(db(), [gap("Boil hard for 1:30.")], "bbb2222");
    await recordReadingGaps(db(), [gap("2 ladles", "ingredients", "unit-unknown")], "a");
    await db()
      .insert(readingGapFixed)
      .values({ pattern: "boil hard for N:N.", fixedAt: new Date(), release: "x" });
    expect((await list()).body.groups.map((g) => g.pattern)).toEqual([
      "N ladles",
      "boil hard for N:N.",
    ]);
  });
});
