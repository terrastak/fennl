import { env } from "cloudflare:test";
import { desc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  BackupComparison,
  BackupList,
  BackupStatus,
  RestoreResult,
} from "../../shared/backups";
import { RECIPE_SCHEMA_VERSION, emptyRecipeContent } from "../../shared/recipe";
import type { ChangeResult } from "../../shared/sync";
import { database } from "../db/client";
import { adminAuditLog, recipe, recipeVersion, session, user } from "../db/schema";
import { expungeRecipes } from "../sync/trash";
import { setUpDatabase, signUpConfirmed, type Visitor } from "../test/visitor";
import { backupsHour, checkBackups } from "./check";
import {
  currentTables,
  deleteBackupsOf,
  nightlyBackups,
  readBackup,
  removeBackupsOfGoneAccounts,
  takeBackup,
} from "./copy";
import { compareTables, restoreBackup } from "./restore";

// Backups (H3): nightly copies, kept by the rules, compared and restored two ways.

const db = () => database(env.DB);
const id = () => crypto.randomUUID();
const DAY = 24 * 60 * 60 * 1000;
let counter = 0;

let admin: Visitor;
let adminId: string;

beforeAll(async () => {
  await setUpDatabase();
  admin = await signUpConfirmed(`backups-admin-${++counter}@example.com`, "Brian Admin");
  adminId = (await admin.session())!.user.id;
  await db().update(user).set({ role: "admin" }).where(eq(user.id, adminId));
});

beforeEach(async () => {
  await db()
    .update(session)
    .set({ authMethod: "passkey", createdAt: new Date(), lastActiveAt: new Date() })
    .where(eq(session.userId, adminId));
});

interface Person {
  v: Visitor;
  userId: string;
  deviceId: string;
}

async function person(): Promise<Person> {
  const v = await signUpConfirmed(`backups-${++counter}@example.com`, "June Lee");
  const userId = (await v.session())!.user.id;
  const deviceId = id();
  expect((await v.request("/api/devices/register", { body: { deviceId } })).status).toBe(200);
  return { v, userId, deviceId };
}

async function push(p: Person, changes: unknown[]): Promise<ChangeResult[]> {
  const res = await p.v.request("/api/sync/push", {
    body: {
      deviceId: p.deviceId,
      schemaVersion: RECIPE_SCHEMA_VERSION,
      sentAt: Date.now(),
      changes,
    },
  });
  expect(res.status).toBe(200);
  const results = ((await res.json()) as { results: ChangeResult[] }).results;
  for (const r of results) if (r.status === "rejected") throw new Error(JSON.stringify(r));
  return results;
}

async function newRecipe(p: Person, title: string) {
  const recipeId = id();
  await push(p, [
    {
      kind: "recipe",
      id: recipeId,
      create: { createdAt: new Date().toISOString(), import: null },
      fields: { ...emptyRecipeContent(), title },
      changedAt: Date.now(),
    },
  ]);
  return recipeId;
}

/** June's library: three recipes, a category, a star. */
async function library() {
  const june = await person();
  const bread = await newRecipe(june, "Banana Bread");
  const chili = await newRecipe(june, "Weeknight Chili");
  const bars = await newRecipe(june, "Lemon Bars");
  const desserts = id();
  await push(june, [
    {
      kind: "category",
      id: desserts,
      create: {},
      fields: { name: "Desserts", parentId: null, sortOrder: 0 },
      changedAt: Date.now(),
    },
    {
      kind: "recipeCategory",
      recipeId: bars,
      categoryId: desserts,
      deleted: false,
      changedAt: Date.now(),
    },
    { kind: "opinion", recipeId: chili, fields: { rating: 4 }, changedAt: Date.now() },
  ]);
  return { june, bread, chili, bars, desserts };
}

/** What happens to June's library after the copy: one deleted, one changed, one added. */
async function changesSince(
  june: Person,
  r: { bread: string; chili: string; bars: string; desserts: string },
) {
  await push(june, [
    { kind: "recipe", id: r.bread, fields: {}, deleted: true, changedAt: Date.now() },
    { kind: "recipe", id: r.chili, fields: { title: "Chili, spicier" }, changedAt: Date.now() },
    {
      kind: "recipeCategory",
      recipeId: r.bars,
      categoryId: r.desserts,
      deleted: true,
      changedAt: Date.now(),
    },
  ]);
  return newRecipe(june, "Pho");
}

async function row(recipeId: string) {
  return db().select().from(recipe).where(eq(recipe.id, recipeId)).get();
}

async function backupOf(userId: string, at = Date.now()) {
  const { id: backupId } = await takeBackup(db(), env.BACKUPS, userId, at);
  const stored = await db()
    .$client.prepare("select r2_key from account_backup where id = ?1")
    .bind(backupId)
    .first<{ r2_key: string }>();
  return { backupId, data: (await readBackup(env.BACKUPS, stored!.r2_key))! };
}

describe("a nightly copy", () => {
  it("holds every record of the person's and reads back whole", async () => {
    const { june } = await library();
    const { data } = await backupOf(june.userId);
    expect(data.userId).toBe(june.userId);
    expect(data.tables.recipe.map((r) => r.title).sort()).toEqual([
      "Banana Bread",
      "Lemon Bars",
      "Weeknight Chili",
    ]);
    expect(data.tables.category).toHaveLength(1);
    expect(data.tables.recipe_category).toHaveLength(1);
    expect(data.tables.recipe_opinion[0]).toMatchObject({ rating: 4 });
    // Compared with now, nothing differs.
    expect(compareTables(data.tables, await currentTables(db(), june.userId), 0)).toMatchObject({
      deleted: [],
      changed: [],
      added: [],
      otherDifferences: 0,
    });
  });

  it("a copy cut short is never taken for whole", async () => {
    const key = `broken/${id()}.ndjson.gz`;
    const text = `${JSON.stringify({ fennlBackup: 1, userId: "x", takenAt: 1, fingerprint: "1:1" })}\n${JSON.stringify({ t: "recipe", r: { id: "a" } })}\n`;
    const gz = await new Response(
      new Blob([text]).stream().pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer();
    await env.BACKUPS.put(key, gz);
    await expect(readBackup(env.BACKUPS, key)).rejects.toThrow("cut short");
  });

  it("is taken only on nights the account changed, and old ones go by the rules", async () => {
    const { june } = await library();
    const night1 = Date.UTC(2030, 0, 10, 9, 17);
    const done = (s: { done: boolean }) => expect(s.done).toBe(true);
    const copies = async () =>
      (
        await db()
          .$client.prepare(
            "select taken_at from account_backup where user_id = ?1 order by taken_at",
          )
          .bind(june.userId)
          .all<{ taken_at: number }>()
      ).results.map((r) => r.taken_at);

    done(await nightlyBackups(db(), env.BACKUPS, null, night1));
    expect(await copies()).toEqual([night1]);
    // The next night, nothing changed: no new copy.
    const night2 = night1 + DAY;
    const s2 = await nightlyBackups(db(), env.BACKUPS, null, night2);
    expect(await copies()).toEqual([night1]);
    expect(s2.unchanged).toBeGreaterThan(0);
    // The same night again does nothing more.
    expect(await nightlyBackups(db(), env.BACKUPS, s2, night2 + 60 * 60_000)).toEqual(s2);
    // A change, then a copy the night after.
    await newRecipe(june, "Pho");
    const night3 = night2 + DAY;
    await nightlyBackups(db(), env.BACKUPS, null, night3);
    expect(await copies()).toEqual([night1, night3]);
    // Two months on, with a copy then: the one from before the 1st stays for that month.
    await newRecipe(june, "Ginger Cookies");
    const later = Date.UTC(2030, 2, 20, 9, 17);
    await nightlyBackups(db(), env.BACKUPS, null, later);
    expect(await copies()).toEqual([night3, later]);
  });

  it("stops when out of time and carries on the next hour", async () => {
    await library();
    let t = 0;
    const clock = () => t;
    const night = Date.UTC(2031, 5, 1, 9, 17);
    const first = await nightlyBackups(db(), env.BACKUPS, null, night, 0, clock);
    expect(first).toMatchObject({ done: false, copied: 0 });
    expect(first.waiting).toBeGreaterThan(0);
    t = 0;
    const next = await nightlyBackups(db(), env.BACKUPS, first, night + 60 * 60_000, 1e9, clock);
    expect(next.done).toBe(true);
    expect(next.copied).toBeGreaterThan(0);
  });

  it("goes with the account, and the job keeps a note of the night", async () => {
    const { june } = await library();
    await backupOf(june.userId);
    const keys = await db()
      .$client.prepare("select r2_key from account_backup where user_id = ?1")
      .bind(june.userId)
      .all<{ r2_key: string }>();
    await db().delete(user).where(eq(user.id, june.userId));
    await removeBackupsOfGoneAccounts(db(), env.BACKUPS);
    for (const { r2_key } of keys.results) expect(await env.BACKUPS.head(r2_key)).toBeNull();

    const other = await library();
    await backupOf(other.june.userId);
    await deleteBackupsOf(db(), env.BACKUPS, other.june.userId);
    expect(
      await db()
        .$client.prepare("select count(*) as n from account_backup where user_id = ?1")
        .bind(other.june.userId)
        .first("n"),
    ).toBe(0);

    const night = await backupsHour(db(), env, Date.UTC(2032, 1, 1, 9, 17));
    expect(night.done).toBe(true);
    expect(await checkBackups(db(), env)).toEqual([]);
  });
});

describe("restoring", () => {
  it("compares the copy with now", async () => {
    const lib = await library();
    const { data } = await backupOf(lib.june.userId);
    await changesSince(lib.june, lib);
    const c = compareTables(data.tables, await currentTables(db(), lib.june.userId), 0);
    expect(c.deleted.map((r) => r.title)).toEqual(["Banana Bread"]);
    expect(c.changed.map((r) => r.title).sort()).toEqual(["Lemon Bars", "Weeknight Chili"]);
    expect(c.added.map((r) => r.title)).toEqual(["Pho"]);
  });

  it("brings back only what's missing, keeping today's version in History", async () => {
    const lib = await library();
    const { data } = await backupOf(lib.june.userId);
    const pho = await changesSince(lib.june, lib);
    const before = (await row(lib.chili))!.serverSeq;
    const result = await restoreBackup(
      db(),
      data,
      await currentTables(db(), lib.june.userId),
      "missing",
    );
    expect(result).toMatchObject({ broughtBack: 1, changed: 2, toTrash: 0 });
    expect((await row(lib.bread))!.deletedAt).toBeNull();
    const chili = (await row(lib.chili))!;
    expect(chili.title).toBe("Weeknight Chili");
    expect(chili.serverSeq).toBeGreaterThan(before);
    expect((await row(pho))!.deletedAt).toBeNull();
    const kept = await db()
      .select()
      .from(recipeVersion)
      .where(eq(recipeVersion.recipeId, lib.chili))
      .all();
    expect(
      kept.some(
        (v) =>
          (JSON.parse(v.snapshot) as { content: { title: string } }).content.title ===
          "Chili, spicier",
      ),
    ).toBe(true);
    // The category link taken off since is back.
    const now = await currentTables(db(), lib.june.userId);
    expect(compareTables(data.tables, now, 0)).toMatchObject({
      deleted: [],
      changed: [],
      added: [{ title: "Pho" }],
    });
  });

  it("replaces the account with the copy: what was added since goes to Trash", async () => {
    const lib = await library();
    const { data } = await backupOf(lib.june.userId);
    const pho = await changesSince(lib.june, lib);
    const result = await restoreBackup(
      db(),
      data,
      await currentTables(db(), lib.june.userId),
      "replace",
    );
    expect(result).toMatchObject({ broughtBack: 1, changed: 2, toTrash: 1 });
    expect((await row(pho))!.deletedAt).not.toBeNull();
    expect(compareTables(data.tables, await currentTables(db(), lib.june.userId), 0)).toMatchObject(
      { deleted: [], changed: [], added: [], otherDifferences: 0 },
    );
  });

  it("brings back a recipe deleted for good, with its star", async () => {
    const lib = await library();
    const { data } = await backupOf(lib.june.userId);
    await push(lib.june, [
      { kind: "recipe", id: lib.chili, fields: {}, deleted: true, changedAt: Date.now() },
    ]);
    await expungeRecipes(db(), [lib.chili]);
    expect((await row(lib.chili))!.expungedAt).not.toBeNull();
    await restoreBackup(db(), data, await currentTables(db(), lib.june.userId), "missing");
    const chili = (await row(lib.chili))!;
    expect(chili).toMatchObject({ title: "Weeknight Chili", expungedAt: null, deletedAt: null });
    expect(
      compareTables(data.tables, await currentTables(db(), lib.june.userId), 0).otherDifferences,
    ).toBe(0);
  });
});

describe("the admin console's routes", () => {
  const call = async <T>(path: string, body?: unknown) => {
    const res = await admin.request(path, body === undefined ? {} : { body });
    return { status: res.status, body: (await res.json()) as T & { error?: string } };
  };

  it("lists, compares and restores, with the passkey again, a reason, and the log", async () => {
    const lib = await library();
    const { backupId } = await backupOf(lib.june.userId);
    await changesSince(lib.june, lib);
    // Only for admins.
    expect(
      (await lib.june.v.request(`/api/admin/accounts/${lib.june.userId}/backups`)).status,
    ).toBe(403);

    const list = await call<BackupList>(`/api/admin/accounts/${lib.june.userId}/backups`);
    expect(list.body.copies).toHaveLength(1);
    expect(list.body.copies[0]).toMatchObject({ id: backupId, recipes: 3, monthly: false });
    const compared = await call<BackupComparison>(
      `/api/admin/accounts/${lib.june.userId}/backups/${backupId}/compare`,
    );
    expect(compared.body.deleted).toHaveLength(1);

    const path = `/api/admin/accounts/${lib.june.userId}/backups/${backupId}/restore`;
    expect((await call(path, { how: "missing", reason: "" })).body.error).toBe("reason_required");
    expect((await call(path, { how: "all", reason: "June asked" })).body.error).toBe("invalid_how");
    await db()
      .update(session)
      .set({ createdAt: new Date(Date.now() - 10 * 60_000) })
      .where(eq(session.userId, adminId));
    expect((await call(path, { how: "missing", reason: "June asked" })).status).toBe(403);
    await db().update(session).set({ createdAt: new Date() }).where(eq(session.userId, adminId));
    const done = await call<RestoreResult>(path, { how: "missing", reason: "June asked" });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ broughtBack: 1 });
    const [logged] = await db()
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.action, "backup.restored"))
      .orderBy(desc(adminAuditLog.createdAt))
      .all();
    expect(logged).toMatchObject({ targetUserId: lib.june.userId, reason: "June asked" });

    const status = await call<BackupStatus>("/api/admin/backups");
    expect(status.status).toBe(200);
    expect(status.body.copies).toBeGreaterThan(0);
  });
});
