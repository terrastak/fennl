import { env } from "cloudflare:test";
import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  RECIPE_SCHEMA_VERSION,
  emptyRecipeContent,
  type RecipeContent,
  type RecipeImport,
} from "../../shared/recipe";
import type { ChangeResult } from "../../shared/sync";
import type { RecipeVersion } from "../../shared/versions";
import { database } from "../db/client";
import { member, organization, recipe, recipeVersion, session } from "../db/schema";
import { createCode } from "../codes/admin";
import { expungeRecipes } from "../sync/trash";
import {
  overrideLimit,
  setUpDatabase,
  signUpConfirmed,
  visitor,
  type Visitor,
} from "../test/visitor";

// Phase E13: importing again from Paprika records the newer version on the recipe, and the
// version before it is kept until someone in the household decides.

const db = () => database(env.DB);
let counter = 0;
const id = () => crypto.randomUUID();

beforeAll(async () => {
  await setUpDatabase();
});

interface Person {
  v: Visitor;
  userId: string;
  deviceId: string;
}

async function person(name = "June Lee"): Promise<Person> {
  const v = await signUpConfirmed(`versions-${++counter}@example.com`, name);
  const userId = (await v.session())!.user.id;
  const deviceId = id();
  const res = await v.request("/api/devices/register", { body: { deviceId } });
  expect(res.status).toBe(200);
  return { v, userId, deviceId };
}

async function share(a: Person, b: Person) {
  const householdId = id();
  await db()
    .insert(organization)
    .values({
      id: householdId,
      name: "Shared",
      slug: `shared-${householdId}`,
      createdAt: new Date(),
    });
  await db()
    .insert(member)
    .values(
      [a, b].map((p) => ({
        id: id(),
        organizationId: householdId,
        userId: p.userId,
        role: p === a ? "owner" : "member",
        createdAt: new Date(),
      })),
    );
  await db()
    .update(session)
    .set({ activeOrganizationId: householdId })
    .where(inArray(session.userId, [a.userId, b.userId]));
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
  return ((await res.json()) as { results: ChangeResult[] }).results;
}

const paprika = (hash: string, uid = "PAPRIKA-1"): RecipeImport => ({
  source: "paprika",
  importJobId: null,
  externalId: uid,
  externalHash: hash,
  importedAt: new Date().toISOString(),
  photos: ["PHOTO-1"],
});

const content = (title: string): RecipeContent => ({ ...emptyRecipeContent(), title });

async function imported(p: Person, title = "Fajitas", uid = "PAPRIKA-1") {
  const recipeId = id();
  const [result] = await push(p, [
    {
      kind: "recipe",
      id: recipeId,
      create: { createdAt: "2015-06-13T13:17:32.000Z", import: paprika("h1", uid) },
      fields: content(title),
      changedAt: Date.now(),
    },
  ]);
  expect(result).toEqual({ status: "applied" });
  return recipeId;
}

async function stored(recipeId: string) {
  const row = await db().select().from(recipe).where(eq(recipe.id, recipeId)).get();
  return { title: row?.title, import: JSON.parse(row?.import ?? "null") as RecipeImport | null };
}

async function call(v: Visitor, method: string, path: string, body?: unknown) {
  const res = await v.request(path, { method, ...(body === undefined ? {} : { body }) });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Record<string, unknown> };
}

const keep = (v: Visitor, recipeIds: unknown[], reason: unknown = "paprika_update") =>
  call(v, "POST", "/api/recipes/versions", { recipeIds, reason });
const versions = async (v: Visitor, recipeId: string) =>
  ((await call(v, "GET", `/api/recipes/${recipeId}/versions`)).body.versions ??
    []) as RecipeVersion[];

describe("importing again from Paprika", () => {
  it("records the newer version on the recipe along with what changed", async () => {
    const june = await person();
    const recipeId = await imported(june);
    const newer = { ...paprika("h2"), photos: ["PHOTO-1", "PHOTO-2"] };
    const [result] = await push(june, [
      {
        kind: "recipe",
        id: recipeId,
        import: newer,
        fields: { title: "Fajitas!" },
        changedAt: Date.now(),
      },
    ]);
    expect(result).toEqual({ status: "applied" });
    expect(await stored(recipeId)).toEqual({ title: "Fajitas!", import: newer });
  });

  it("can record the newer version alone, when nothing in the recipe changed", async () => {
    const june = await person();
    const recipeId = await imported(june);
    const newer = paprika("h3");
    expect(
      await push(june, [
        { kind: "recipe", id: recipeId, import: newer, fields: {}, changedAt: Date.now() },
      ]),
    ).toEqual([{ status: "applied" }]);
    expect((await stored(recipeId)).import?.externalHash).toBe("h3");
    // Sending it again changes nothing.
    expect(
      await push(june, [
        { kind: "recipe", id: recipeId, import: newer, fields: {}, changedAt: Date.now() },
      ]),
    ).toEqual([{ status: "unchanged" }]);
  });

  it("never records another source's version on a recipe", async () => {
    const june = await person();
    const recipeId = await imported(june, "Fajitas", "PAPRIKA-A");
    const other = paprika("h9", "PAPRIKA-B");
    expect(
      await push(june, [
        { kind: "recipe", id: recipeId, import: other, fields: {}, changedAt: Date.now() },
      ]),
    ).toEqual([{ status: "unchanged" }]);
    expect((await stored(recipeId)).import?.externalId).toBe("PAPRIKA-A");
  });

  it("refuses Paprika recipes on a plan without imports that cost nothing", async () => {
    const june = await person();
    const recipeId = await imported(june);
    await overrideLimit(june.v, "structured_imports_per_day", 0);
    const [created] = await push(june, [
      {
        kind: "recipe",
        id: id(),
        create: { createdAt: new Date().toISOString(), import: paprika("h1", "PAPRIKA-2") },
        fields: content("Tacos"),
        changedAt: Date.now(),
      },
    ]);
    expect(created).toMatchObject({ status: "rejected", reason: "invalid" });
    const [updated] = await push(june, [
      { kind: "recipe", id: recipeId, import: paprika("h2"), fields: {}, changedAt: Date.now() },
    ]);
    expect(updated).toMatchObject({ status: "rejected", reason: "invalid" });
    // Editing the recipe itself is still fine.
    expect(
      await push(june, [
        { kind: "recipe", id: recipeId, fields: { title: "Mine" }, changedAt: Date.now() },
      ]),
    ).toEqual([{ status: "applied" }]);
  });
});

describe("earlier versions", () => {
  it("keeps the recipe as the server has it, with the importer's own stars and note", async () => {
    const june = await person();
    const recipeId = await imported(june, "Before");
    await push(june, [
      {
        kind: "opinion",
        recipeId,
        fields: { rating: 4, note: "Less onion" },
        changedAt: Date.now(),
      },
    ]);
    expect((await keep(june.v, [recipeId])).body).toEqual({ kept: [recipeId] });
    await push(june, [
      { kind: "recipe", id: recipeId, fields: { title: "After" }, changedAt: Date.now() },
    ]);

    const [version] = await versions(june.v, recipeId);
    expect(version).toMatchObject({
      recipeId,
      reason: "paprika_update",
      authorUserId: june.userId,
      snapshot: {
        content: { ...emptyRecipeContent(), title: "Before" },
        opinion: { userId: june.userId, rating: 4, note: "Less onion" },
      },
    });
  });

  it("keeps the notes' links in the version (U28)", async () => {
    const june = await person();
    const recipeId = await imported(june, "Pie");
    const noteLinks = [{ text: "Serve with gravy.", recipeId: id() }];
    await push(june, [
      {
        kind: "recipe",
        id: recipeId,
        fields: { notes: "Serve with gravy.", noteLinks },
        changedAt: Date.now(),
      },
    ]);
    expect((await keep(june.v, [recipeId])).body).toEqual({ kept: [recipeId] });
    const version = (await versions(june.v, recipeId)).find((v) => v.reason === "paprika_update");
    expect(version?.snapshot.content).toMatchObject({ notes: "Serve with gravy.", noteLinks });
  });

  it("keeps the first version when importing again before anyone decided", async () => {
    const june = await person();
    const recipeId = await imported(june, "First");
    await keep(june.v, [recipeId]);
    await push(june, [
      { kind: "recipe", id: recipeId, fields: { title: "Second" }, changedAt: Date.now() },
    ]);
    expect((await keep(june.v, [recipeId])).body).toEqual({ kept: [recipeId] });
    // (The edit keeps a history version of its own, G2.)
    const kept = (await versions(june.v, recipeId)).filter((v) => v.reason === "paprika_update");
    expect(kept).toHaveLength(1);
    expect(kept[0]?.snapshot.content.title).toBe("First");
  });

  it("is the household's: a partner sees and decides; nobody else can", async () => {
    const june = await person("June Lee");
    const sam = await person("Sam Lee");
    const stranger = await person("Pat Smith");
    await share(june, sam);
    const recipeId = await imported(june);
    expect((await keep(stranger.v, [recipeId])).body).toEqual({ kept: [] });
    await keep(sam.v, [recipeId]);
    const [version] = await versions(june.v, recipeId);
    expect(version).toBeDefined();
    expect(await versions(stranger.v, recipeId)).toEqual([]);
    expect(
      (await call(stranger.v, "DELETE", `/api/recipes/${recipeId}/versions/${version!.id}`)).status,
    ).toBe(404);
    expect(
      (await call(sam.v, "DELETE", `/api/recipes/${recipeId}/versions/${version!.id}`)).status,
    ).toBe(204);
    expect(await versions(june.v, recipeId)).toEqual([]);
  });

  it("goes when the recipe is deleted for good", async () => {
    const june = await person();
    const recipeId = await imported(june);
    await keep(june.v, [recipeId]);
    await push(june, [
      { kind: "recipe", id: recipeId, deleted: true, fields: {}, changedAt: Date.now() },
    ]);
    expect(await expungeRecipes(db(), [recipeId])).toBe(1);
    const left = await db()
      .select()
      .from(recipeVersion)
      .where(eq(recipeVersion.recipeId, recipeId))
      .all();
    expect(left).toEqual([]);
  });

  it("turns away bad requests and needs a signed-in person", async () => {
    const june = await person();
    expect((await keep(june.v, [])).status).toBe(400);
    expect((await keep(june.v, ["x"])).status).toBe(400);
    expect((await keep(june.v, [id()], "because")).status).toBe(400);
    expect((await keep(june.v, Array.from({ length: 51 }, id))).status).toBe(400);
    expect((await keep(visitor(), [id()])).status).toBe(401);
    expect((await call(visitor(), "GET", `/api/recipes/${id()}/versions`)).status).toBe(401);
  });
});

describe("version history (G2)", () => {
  async function made(p: Person, title: string) {
    const recipeId = id();
    const [result] = await push(p, [
      {
        kind: "recipe",
        id: recipeId,
        create: { createdAt: new Date().toISOString(), import: null },
        fields: content(title),
        changedAt: Date.now(),
      },
    ]);
    expect(result).toEqual({ status: "applied" });
    return recipeId;
  }
  const retitle = (p: Person, recipeId: string, title: string, at = Date.now()) =>
    push(p, [{ kind: "recipe", id: recipeId, fields: { title }, changedAt: at }]);
  const answer = async (v: Visitor, recipeId: string) =>
    (await call(v, "GET", `/api/recipes/${recipeId}/versions`)).body as unknown as {
      versions: RecipeVersion[];
      limited: boolean;
      full?: boolean;
    };

  it("keeps the recipe as it was before each change, saying when and who changed each part", async () => {
    const june = await person();
    const recipeId = await made(june, "Chili");
    // A new recipe isn't a version of anything.
    expect((await answer(june.v, recipeId)).versions).toEqual([]);
    expect(await retitle(june, recipeId, "Dave's Chili")).toEqual([{ status: "applied" }]);
    const kept = (await answer(june.v, recipeId)).versions;
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ reason: "edit", authorUserId: june.userId });
    expect(kept[0]!.snapshot.content.title).toBe("Chili");
    expect(kept[0]!.snapshot.categories).toEqual([]);
    expect(kept[0]!.snapshot.fieldBy?.title).toBe(june.userId);
    expect(typeof kept[0]!.snapshot.fieldTimes?.title).toBe("number");
    // The same change sent again, or a move to Trash, keeps nothing more.
    expect(await retitle(june, recipeId, "Dave's Chili")).toEqual([{ status: "unchanged" }]);
    await push(june, [
      { kind: "recipe", id: recipeId, deleted: true, fields: {}, changedAt: Date.now() },
    ]);
    expect((await answer(june.v, recipeId)).versions).toHaveLength(1);
  });

  it("keeps one version for the changes a push brings together, and at most 50", async () => {
    const june = await person();
    const recipeId = await made(june, "Soup");
    const at = Date.now();
    await push(june, [
      { kind: "recipe", id: recipeId, fields: { title: "Soup 2" }, changedAt: at },
      { kind: "recipe", id: recipeId, fields: { notes: "Hot." }, changedAt: at + 1 },
    ]);
    await retitle(june, recipeId, "Soup 3");
    expect(
      await db().select().from(recipeVersion).where(eq(recipeVersion.recipeId, recipeId)),
    ).toHaveLength(2);
    // Spread out in time, each change keeps one; only the 50 newest stay.
    const rows = Array.from({ length: 52 }, (_, i) => ({
      id: id(),
      recipeId,
      ownerUserId: june.userId,
      snapshot: JSON.stringify({ content: content(`Old ${i}`), opinion: null }),
      reason: "edit",
      authorUserId: june.userId,
      createdAt: new Date(Date.now() - (60 - i) * 60_000),
    }));
    for (let i = 0; i < rows.length; i += 10) {
      await db()
        .insert(recipeVersion)
        .values(rows.slice(i, i + 10));
    }
    await retitle(june, recipeId, "Soup 4");
    // Counted in the database: Free is given only the newest (below).
    const all = await db().select().from(recipeVersion).where(eq(recipeVersion.recipeId, recipeId));
    expect(all).toHaveLength(50);
    expect(all.some((v) => JSON.parse(v.snapshot).content.title === "Soup 3")).toBe(true);
  });

  it("keeps the plan's number of versions, saying once when a recipe's history first fills", async () => {
    const june = await person();
    const code = await createCode(
      db(),
      {
        code: `HISTORY-${++counter}`,
        label: "History tests",
        tier: "individual",
        access: { forever: true },
        allowsSignUp: true,
        maxUses: null,
        redeemBy: null,
      },
      null,
    );
    expect((await june.v.request("/api/codes/redeem", { body: { code: code.code } })).status).toBe(
      200,
    );
    await overrideLimit(june.v, "history_versions_kept", 2);
    const recipeId = await made(june, "Stew");
    const send = async (title: string, at: number) => {
      const res = await june.v.request("/api/sync/push", {
        body: {
          deviceId: june.deviceId,
          schemaVersion: RECIPE_SCHEMA_VERSION,
          sentAt: at,
          changes: [{ kind: "recipe", id: recipeId, fields: { title }, changedAt: at }],
        },
      });
      return (await res.json()) as { historyFull?: string[] };
    };
    const at = Date.now() - 10_000;
    expect((await send("Stew 2", at)).historyFull).toBeUndefined();
    expect((await send("Stew 3", at + 1000)).historyFull).toBeUndefined();
    expect((await answer(june.v, recipeId)).full).toBe(false);
    // The third change lets the oldest go: said once, never again for this recipe.
    expect((await send("Stew 4", at + 2000)).historyFull).toEqual([recipeId]);
    expect((await send("Stew 5", at + 3000)).historyFull).toBeUndefined();
    const now = await answer(june.v, recipeId);
    expect(now.full).toBe(true);
    expect(now.versions.map((v) => v.snapshot.content.title)).toEqual(["Stew 3", "Stew 4"]);
  });

  it("gives a plan without history only the most recent version", async () => {
    const june = await person();
    const recipeId = await made(june, "Bread");
    await retitle(june, recipeId, "Bread 2");
    await retitle(june, recipeId, "Bread 3");
    // A new account is on Free: go back one change.
    const free = await answer(june.v, recipeId);
    expect(free.limited).toBe(true);
    expect(free.versions).toHaveLength(1);
    expect(free.versions[0]!.snapshot.content.title).toBe("Bread 2");
  });
});
