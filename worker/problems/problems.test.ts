import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ProblemsPage } from "../../shared/problems";
import { database } from "../db/client";
import { adminAuditLog, emailMessage, problem, session, user } from "../db/schema";
import { devOutbox } from "../email/outbox";
import { Hono } from "hono";
import { captureServerProblems } from "./capture";
import { setUpDatabase, signUpConfirmed, visitor, type Visitor } from "../test/visitor";
import { recordProblem, removeOldProblems, sendDueProblemEmails } from "./record";
import { checkServiceLimits } from "./services";

// Problems (H4): recorded by kind, emailed when new, back after a quiet day or in a burst, shown in
// Records › Problems with the services, and marked fixed.

const db = () => database(env.DB);
const HOUR = 60 * 60 * 1000;
let counter = 0;
const email = (label: string) => `problems-${label}-${++counter}@example.com`;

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

const row = async (key: string) =>
  db().select().from(problem).where(eq(problem.fingerprint, key)).get();
const ownerEmails = () => devOutbox.list("owner@example.com");

describe("recording a problem", () => {
  it("emails when a kind is new, back after a quiet day, or comes in a burst", async () => {
    const now = Date.now();
    const key = `test-${++counter}`;
    await recordProblem(db(), { source: "server", key, title: "Something broke" }, now);
    expect((await row(key))?.emailDue).toBe("new");
    await sendDueProblemEmails(db(), env, now);
    expect(ownerEmails()[0]?.subject).toBe("Fennl: a new problem, “Something broke”");
    expect((await row(key))?.emailDue).toBeNull();

    // Again soon: counted, no email.
    await recordProblem(db(), { source: "server", key, title: "Something broke" }, now + 1000);
    expect(await row(key)).toMatchObject({ count: 2, emailDue: null });
    // After a quiet day: back.
    const later = now + 25 * HOUR;
    await recordProblem(db(), { source: "server", key, title: "Something broke" }, later);
    expect((await row(key))?.emailDue).toBe("back");

    // An import failing emails only on the 20th in an hour.
    const imports = `test-${++counter}`;
    for (let i = 1; i <= 20; i++) {
      await recordProblem(
        db(),
        { source: "import", key: imports, title: "An import failed" },
        now + i,
      );
      const due = (await row(imports))?.emailDue;
      expect(due).toBe(i < 20 ? null : "burst");
    }
  });

  it("emails housekeeping still failing a day later, and keeps 90 days", async () => {
    const now = Date.now();
    const key = `test-${++counter}`;
    await recordProblem(
      db(),
      { source: "housekeeping", key, title: "Hourly job: Trash failed" },
      now,
    );
    await sendDueProblemEmails(db(), env, now);
    await recordProblem(
      db(),
      { source: "housekeeping", key, title: "Hourly job: Trash failed" },
      now + 2 * HOUR,
    );
    expect((await row(key))?.emailDue).toBeNull();
    await recordProblem(
      db(),
      { source: "housekeeping", key, title: "Hourly job: Trash failed" },
      now + 24 * HOUR + 1,
    );
    expect((await row(key))?.emailDue).toBe("still");
    await removeOldProblems(db(), now + 200 * 24 * HOUR);
    expect(await row(key)).toBeUndefined();
  });
});

describe("where problems come from", () => {
  it("a server error, with what it threw", async () => {
    const throwing = new Hono<{ Bindings: Env }>();
    captureServerProblems(throwing, "abc1234");
    throwing.get("/api/test-throws", () => {
      throw new Error("database is locked 1234567");
    });
    const res = await throwing.request("/api/test-throws", {}, env);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "server_error" });
    const page = await admin.request("/api/admin/problems?show=open");
    const body = (await page.json()) as ProblemsPage;
    const found = body.problems.find((p) => p.title === "Error: database is locked N");
    expect(found).toMatchObject({
      source: "server",
      place: "GET /api/test-throws",
      release: "abc1234",
      state: "new",
    });
  });

  it("a browser's report, signed in or not; nothing for a malformed one", async () => {
    const v = await signUpConfirmed(email("browser"), "Dana Park");
    const report = {
      kind: "error",
      message: "TypeError: Cannot read properties of undefined (reading 'title')",
      stack:
        "TypeError: ...\n    at RecipePage (https://beta.fennl.app/assets/index-abc.js:1:2345)",
      page: "/recipes/0f0a1b2c-1111-4222-8333-444455556666",
      release: "abc1234",
    };
    expect((await v.request("/api/problems", { body: report })).status).toBe(204);
    expect((await visitor().request("/api/problems", { body: report })).status).toBe(204);
    expect((await v.request("/api/problems", { body: { kind: "boom" } })).status).toBe(400);
    const body = (await (await admin.request("/api/admin/problems")).json()) as ProblemsPage;
    const found = body.problems.find((p) => p.title.startsWith("TypeError: Cannot read"));
    expect(found).toMatchObject({
      source: "browser",
      place: "/recipes/:id",
      release: "abc1234",
      count: 2,
      peopleCount: 1,
      people: [{ name: "Dana Park" }],
    });
  });

  it("emails near the plan's daily allowance", async () => {
    const now = Date.now();
    const v = await signUpConfirmed(email("emails"));
    const userId = (await v.session())!.user.id;
    for (let i = 0; i < 80; i += 10) {
      await db()
        .insert(emailMessage)
        .values(
          Array.from({ length: 10 }, () => ({
            id: crypto.randomUUID(),
            providerId: `dev-${crypto.randomUUID()}`,
            userId,
            kind: "verification",
            toAddress: "x@example.com",
            sentAt: new Date(now),
            status: "delivered",
            statusAt: new Date(now),
          })),
        );
    }
    await checkServiceLimits(db(), now);
    const day = new Date(now).toISOString().slice(0, 10);
    expect((await row(`limits-emails-day-${day}`))?.emailDue).toBe("new");
  });
});

describe("Records › Problems", () => {
  it("lists with the services, counts new ones, opens and marks fixed, for admins only", async () => {
    const v = await signUpConfirmed(email("plain"));
    expect((await v.request("/api/admin/problems")).status).toBe(403);
    await visitor().request("/api/site-check");
    const key = `test-${++counter}`;
    await recordProblem(db(), { source: "browser", key, title: "A page broke" });
    const page = (await (await admin.request("/api/admin/problems")).json()) as ProblemsPage;
    expect(page.services.site.checkedAt).not.toBeNull();
    expect(page.services.emails.perDay).toBe(100);
    const count = async () =>
      ((await (await admin.request("/api/admin/problems/count")).json()) as { new: number }).new;
    const before = await count();
    expect(
      (await admin.request(`/api/admin/problems/${key}/seen`, { method: "POST" })).status,
    ).toBe(204);
    expect(await count()).toBe(before - 1);

    const fixed = await admin.request(`/api/admin/problems/${key}/fixed`, {
      body: { fixed: true },
    });
    expect(fixed.status).toBe(204);
    const logged = await db()
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.action, "problem.fixed"))
      .all();
    expect(logged.some((l) => JSON.parse(l.details ?? "{}").problem === key)).toBe(true);
    const fixedList = (await (
      await admin.request("/api/admin/problems?show=fixed")
    ).json()) as ProblemsPage;
    expect(fixedList.problems.some((p) => p.fingerprint === key)).toBe(true);

    // It happens again: back in Open, emailed as back.
    await recordProblem(db(), { source: "browser", key, title: "A page broke" });
    expect(await row(key)).toMatchObject({ fixedAt: null, emailDue: "back" });
  });
});
