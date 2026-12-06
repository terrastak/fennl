import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { RECIPE_SCHEMA_VERSION, emptyRecipeContent } from "../../shared/recipe";
import { SHARPER_PHOTO_RULES, type SharperPhotoDue } from "../../shared/sharperPhotos";
import { createCode } from "../codes/admin";
import { database } from "../db/client";
import { sharperPhoto } from "../db/schema";
import { expungeRecipes } from "../sync/trash";
import { setUpDatabase, signUpConfirmed, type Visitor } from "../test/visitor";
import { pagePhotoUrl } from "./find";

// U44: sharper photos for recipes imported from Paprika: noting recipes, what's due, the server
// finding the photo (the photo's address, then the recipe page), and marking it done.

const db = () => database(env.DB);
let counter = 0;

beforeAll(async () => {
  await setUpDatabase();
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface Person {
  v: Visitor;
  userId: string;
  deviceId: string;
}

async function person(): Promise<Person> {
  const v = await signUpConfirmed(`sharper-${++counter}@example.com`);
  const deviceId = crypto.randomUUID();
  expect((await v.request("/api/devices/register", { body: { deviceId } })).status).toBe(200);
  return { v, userId: (await v.session())!.user.id, deviceId };
}

async function premiumPerson(): Promise<Person> {
  const p = await person();
  const code = await createCode(
    db(),
    {
      code: `SHARPER-${counter}`,
      label: "Sharper photo tests",
      tier: "individual",
      access: { forever: true },
      allowsSignUp: true,
      maxUses: null,
      redeemBy: null,
    },
    null,
  );
  expect((await p.v.request("/api/codes/redeem", { body: { code: code.code } })).status).toBe(200);
  return p;
}

async function recipeOf(p: Person): Promise<string> {
  const id = crypto.randomUUID();
  const res = await p.v.request("/api/sync/push", {
    body: {
      deviceId: p.deviceId,
      schemaVersion: RECIPE_SCHEMA_VERSION,
      sentAt: Date.now(),
      changes: [
        {
          kind: "recipe",
          id,
          changedAt: Date.now(),
          create: { createdAt: new Date().toISOString(), import: null },
          fields: { ...emptyRecipeContent(), title: "Meatloaf" },
        },
      ],
    },
  });
  expect(res.status).toBe(200);
  return id;
}

const HASH = "a".repeat(64);
const PHOTO = "https://photos.example.com/meatloaf.jpg";
const PAGE = "https://cooking.example.com/meatloaf";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

const note = (p: Person, recipeId: string, pageUrl: string | null = PAGE) =>
  p.v.request("/api/sharper-photos", {
    body: { items: [{ recipeId, imageHash: HASH, photoUrl: PHOTO, pageUrl }] },
  });

async function due(p: Person): Promise<SharperPhotoDue[]> {
  const res = await p.v.request("/api/sharper-photos/due");
  expect(res.status).toBe(200);
  return ((await res.json()) as { due: SharperPhotoDue[] }).due;
}

const row = (recipeId: string) =>
  db().select().from(sharperPhoto).where(eq(sharperPhoto.recipeId, recipeId)).get();

/** Answers each fetched address from `sites`; anything else can't be reached. */
function web(sites: Record<string, () => Response>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    const answer = sites[url];
    if (!answer) throw new TypeError("fetch failed");
    return answer();
  });
}

const page = (image: string) =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: "Meatloaf",
    image,
    recipeIngredient: ["1 pound beef"],
    recipeInstructions: [{ "@type": "HowToStep", text: "Bake." }],
  })}</script></head><body></body></html>`;

describe("noting recipes", () => {
  it("keeps the household's recipes, once each, waiting", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    const res = await note(p, recipeId);
    expect(await res.json()).toEqual({ noted: 1 });
    expect(await row(recipeId)).toMatchObject({
      ownerUserId: p.userId,
      state: "waiting",
      photoUrl: PHOTO,
      pageUrl: PAGE,
    });
    // Noted again (the file chosen again): what it has stays.
    await db()
      .update(sharperPhoto)
      .set({ state: "failed" })
      .where(eq(sharperPhoto.recipeId, recipeId));
    await note(p, recipeId);
    expect((await row(recipeId))?.state).toBe("failed");
  });

  it("leaves out others' recipes and refuses what isn't valid", async () => {
    const p = await premiumPerson();
    const other = await premiumPerson();
    const theirs = await recipeOf(other);
    expect(await (await note(p, theirs)).json()).toEqual({ noted: 0 });
    expect(await row(theirs)).toBeUndefined();
    const bad = await p.v.request("/api/sharper-photos", {
      body: {
        items: [
          { recipeId: theirs, imageHash: HASH, photoUrl: "ftp://x.example/a.jpg", pageUrl: null },
        ],
      },
    });
    expect(bad.status).toBe(400);
  });

  it("notes nothing on a plan without photos", async () => {
    const p = await person();
    const recipeId = await recipeOf(p);
    expect(await (await note(p, recipeId)).json()).toEqual({ noted: 0 });
    expect(await due(p)).toEqual([]);
  });
});

describe("what's due", () => {
  it("follows the owner's switch", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    await note(p, recipeId);
    expect(await due(p)).toEqual([{ recipeId, imageHash: HASH }]);
    const off = await p.v.request("/api/account/sharper-photos", {
      method: "PUT",
      body: { on: false },
    });
    expect(off.status).toBe(200);
    expect((await p.v.session())!.user.sharperPhotosOff).toBe(true);
    expect(await due(p)).toEqual([]);
    await p.v.request("/api/account/sharper-photos", { method: "PUT", body: { on: true } });
    expect(await due(p)).toHaveLength(1);
  });
});

describe("finding the photo", () => {
  it("answers the photo from its own address, saying it's Fennl", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    await note(p, recipeId);
    const fetched = web({ [PHOTO]: () => new Response(JPEG) });
    const res = await p.v.request(`/api/sharper-photos/${recipeId}/photo`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("x-fennl-found")).toBe("photo");
    const init = fetched.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>)["user-agent"]).toContain("Fennl");
    // Being fetched: not offered again until it's done or its time runs out.
    expect(await due(p)).toEqual([]);
    expect((await p.v.request(`/api/sharper-photos/${recipeId}/photo`)).status).toBe(404);
    const done = await p.v.request(`/api/sharper-photos/${recipeId}/done`, {
      body: { result: "replaced" },
    });
    expect(done.status).toBe(200);
    expect(await row(recipeId)).toMatchObject({
      state: "replaced",
      detail: "replaced",
      claimedUntil: null,
    });
  });

  it("takes the page's photo now when the photo's address is gone", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    await note(p, recipeId);
    const moved = "https://photos.example.com/new/meatloaf.jpg";
    web({
      [PHOTO]: () => new Response("not here", { status: 404 }),
      [PAGE]: () => new Response(page(moved), { headers: { "content-type": "text/html" } }),
      [moved]: () => new Response(JPEG),
    });
    const res = await p.v.request(`/api/sharper-photos/${recipeId}/photo`);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-fennl-found")).toBe("page");
  });

  it("leaves a refused photo for the extension", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    await note(p, recipeId);
    web({ [PHOTO]: () => new Response("no", { status: 403 }) });
    expect((await p.v.request(`/api/sharper-photos/${recipeId}/photo`)).status).toBe(204);
    expect(await row(recipeId)).toMatchObject({ state: "refused", detail: "photo_refused" });
  });

  it("gives up when the photo and the page are gone", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    await note(p, recipeId);
    web({
      [PHOTO]: () => new Response("gone", { status: 410 }),
      [PAGE]: () => new Response("gone", { status: 404 }),
    });
    expect((await p.v.request(`/api/sharper-photos/${recipeId}/photo`)).status).toBe(204);
    expect(await row(recipeId)).toMatchObject({ state: "failed", detail: "page_gone" });
  });

  it("takes a page that's not a photo as gone", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    await note(p, recipeId, null);
    web({ [PHOTO]: () => new Response("<html>Not found</html>", { status: 200 }) });
    expect((await p.v.request(`/api/sharper-photos/${recipeId}/photo`)).status).toBe(204);
    expect(await row(recipeId)).toMatchObject({ state: "failed", detail: "no_page" });
  });

  it("tries a site that can't be reached again later, a few times", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    await note(p, recipeId, null);
    web({});
    expect((await p.v.request(`/api/sharper-photos/${recipeId}/photo`)).status).toBe(204);
    const later = await row(recipeId);
    expect(later).toMatchObject({ state: "waiting", tries: 1, detail: "unreachable" });
    expect(later!.nextTryAt.getTime()).toBeGreaterThan(Date.now() + 60 * 60 * 1000);
    expect(await due(p)).toEqual([]);
    // The last try: then it's given up.
    await db()
      .update(sharperPhoto)
      .set({ nextTryAt: new Date(0), tries: SHARPER_PHOTO_RULES.maxTries - 1 })
      .where(eq(sharperPhoto.recipeId, recipeId));
    expect((await p.v.request(`/api/sharper-photos/${recipeId}/photo`)).status).toBe(204);
    expect((await row(recipeId))?.state).toBe("failed");
  });

  it("never fetches from addresses that aren't the public web", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    await p.v.request("/api/sharper-photos", {
      body: {
        items: [{ recipeId, imageHash: HASH, photoUrl: "http://127.0.0.1/a.jpg", pageUrl: null }],
      },
    });
    const fetched = web({});
    expect((await p.v.request(`/api/sharper-photos/${recipeId}/photo`)).status).toBe(204);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("keeps Paprika's photo when the device says so", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    await note(p, recipeId);
    web({ [PHOTO]: () => new Response(JPEG) });
    await p.v.request(`/api/sharper-photos/${recipeId}/photo`);
    await p.v.request(`/api/sharper-photos/${recipeId}/done`, { body: { result: "not_same" } });
    expect(await row(recipeId)).toMatchObject({ state: "kept", detail: "not_same" });
    const bad = await p.v.request(`/api/sharper-photos/${recipeId}/done`, {
      body: { result: "nope" },
    });
    expect(bad.status).toBe(400);
  });
});

describe("deleting for good", () => {
  it("removes the recipe's note", async () => {
    const p = await premiumPerson();
    const recipeId = await recipeOf(p);
    await note(p, recipeId);
    await p.v.request("/api/sync/push", {
      body: {
        deviceId: p.deviceId,
        schemaVersion: RECIPE_SCHEMA_VERSION,
        sentAt: Date.now(),
        changes: [
          { kind: "recipe", id: recipeId, deleted: true, fields: {}, changedAt: Date.now() },
        ],
      },
    });
    expect(await expungeRecipes(db(), [recipeId])).toBe(1);
    expect(await row(recipeId)).toBeUndefined();
  });
});

describe("pagePhotoUrl", () => {
  it("is the recipe's own photo", () => {
    expect(pagePhotoUrl(page("https://p.example.com/a.jpg"), PAGE)).toBe(
      "https://p.example.com/a.jpg",
    );
    expect(pagePhotoUrl("<html><body>No recipe</body></html>", PAGE)).toBeNull();
  });
});
