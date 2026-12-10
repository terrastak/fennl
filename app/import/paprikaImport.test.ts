import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { Usage } from "../../shared/limits";
import { bytesSource } from "../../shared/paprikaFile";
import type { SyncChange } from "../../shared/sync";
import { categoryTree } from "../categories/tree";
import type { PhotoCache } from "../photos/cache";
import type { ImportedRecipe, RecipeDetail } from "../sync/dbProtocol";
import {
  planPaprika,
  previewPaprika,
  runPaprikaImport,
  smallAsItIs,
  type ImportContext,
  type PaprikaChoices,
  type PaprikaPreview,
  type PaprikaProgress,
} from "./paprikaImport";

const SAMPLE = join(
  import.meta.dirname,
  "../../import-quality/test_paprika/owner-library-sample.paprikarecipes",
);

async function sample(existing: ImportedRecipe[] = []): Promise<PaprikaPreview> {
  const source = bytesSource(new Uint8Array(await readFile(SAMPLE)));
  return previewPaprika(source, "My Recipes.paprikarecipes", existing, null, () => undefined);
}

const imported = (uid: string, hash: string | null, more: Partial<ImportedRecipe> = {}) =>
  ({
    id: crypto.randomUUID(),
    ownerUserId: "me",
    title: "Earlier",
    import: {
      source: "paprika",
      importJobId: null,
      externalId: uid,
      externalHash: hash,
      importedAt: "2026-10-01T00:00:00.000Z",
      photos: [],
    },
    inTrash: false,
    galleryPhotos: 0,
    ...more,
  }) satisfies ImportedRecipe;

const free: Usage = {
  recipes: 95,
  textBytes: 0,
  maxRecipes: 100,
  maxTextBytes: 3 * 1024 * 1024,
  maxRecipeBytes: 256 * 1024,
};

describe("previewing a Paprika file", () => {
  it("finds every recipe, new when nothing was imported before", async () => {
    const preview = await sample();
    expect(preview.items).toHaveLength(8);
    expect(preview.problems).toEqual([]);
    expect(preview.items.every((item) => item.status === "new")).toBe(true);
    expect(preview.items.every((item) => item.photos.length === 1)).toBe(true);
  });

  it("matches recipes imported before by Paprika's id", async () => {
    const first = await sample();
    const [a, b, c] = first.items;
    const preview = await sample([
      imported(a!.uid, a!.hash, {
        import: { ...imported(a!.uid, a!.hash).import, photos: [a!.photos[0]!.hash] },
      }),
      imported(b!.uid, "an older hash"),
      imported(c!.uid, c!.hash, { inTrash: true }),
    ]);
    const status = (uid: string) => preview.items.find((item) => item.uid === uid);
    expect(status(a!.uid)).toMatchObject({ status: "unchanged", missingPhotos: [] });
    expect(status(b!.uid)).toMatchObject({ status: "changed" });
    expect(status(b!.uid)?.missingPhotos).toHaveLength(1);
    expect(status(c!.uid)?.status).toBe("in_trash");
  });
});

describe("previewing a Mela or Crouton library (U57)", () => {
  it("reads it as a library like Paprika's, matched by the app's own id", async () => {
    const crumb = (uuid: string, name: string) =>
      strToU8(
        JSON.stringify({
          uuid,
          name,
          ingredients: [{ order: 1, ingredient: { name: "flour" } }],
          steps: [{ order: 1, step: "Mix." }],
        }),
      );
    const file = zipSync({ "R/a.crumb": crumb("c-1", "One"), "R/b.crumb": crumb("c-2", "Two") });
    const read = (existing: ImportedRecipe[]) =>
      previewPaprika(bytesSource(file), "Crouton.zip", existing, null, () => undefined, "crouton");
    const first = await read([]);
    expect(first.app).toBe("crouton");
    expect(first.items.map((item) => [item.title, item.status])).toEqual([
      ["One", "new"],
      ["Two", "new"],
    ]);
    const [one, two] = first.items;
    const again = await read([
      imported(one!.uid, one!.hash, {
        import: { ...imported(one!.uid, one!.hash).import, source: "crouton" },
      }),
      imported(two!.uid, "older", {
        import: { ...imported(two!.uid, "older").import, source: "crouton" },
      }),
    ]);
    expect(again.items.map((item) => item.status)).toEqual(["unchanged", "changed"]);
  });
});

describe("planning the import", () => {
  it("adds new recipes while the plan has room, and lists the rest", async () => {
    const plan = planPaprika(await sample(), free, {
      enabled: false,
      maxPerRecipe: 0,
      maxFileBytes: null,
    });
    expect(plan.add).toHaveLength(5);
    expect(plan.needRoom).toHaveLength(3);
    expect(plan.photos).toBe(0);
  });

  it("counts photos to bring in when the plan has photos", async () => {
    const preview = await sample();
    const plan = planPaprika(preview, null, {
      enabled: true,
      maxPerRecipe: 10,
      maxFileBytes: null,
    });
    expect(plan.add).toHaveLength(8);
    expect(plan.needRoom).toEqual([]);
    expect(plan.photos).toBe(8);
    expect(plan.photoBytes).toBe(
      preview.items.reduce((sum, item) => sum + item.photos[0]!.bytes, 0),
    );
  });

  it("keeps changed, unchanged and Trash apart", async () => {
    const first = await sample();
    const [a, b, c] = first.items;
    const plan = planPaprika(
      await sample([
        imported(a!.uid, a!.hash),
        imported(b!.uid, "an older hash"),
        imported(c!.uid, c!.hash, { inTrash: true }),
      ]),
      null,
      null,
    );
    expect(plan.unchanged).toBe(1);
    // Each recipe in Trash is listed, for the person to choose what happens to it (U30).
    expect(plan.inTrash.map((item) => item.uid)).toEqual([c!.uid]);
    expect(plan.changed.map((item) => item.uid)).toEqual([b!.uid]);
    expect(plan.add).toHaveLength(5);
  });
});

describe("importing (U30)", () => {
  const photoPlan = { enabled: true, maxPerRecipe: 10, maxFileBytes: null };
  const tree = categoryTree({ categories: [], links: [], recipeOwners: {} }, "me");

  /** A context that records what the import saves and sends. */
  function context(more: Partial<ImportContext> = {}) {
    const saved: SyncChange[][] = [];
    const smallRequests: Blob[][] = [];
    const large: Blob[] = [];
    const progress: PaprikaProgress[] = [];
    let flushes = 0;
    const ctx: ImportContext = {
      me: "me",
      tree,
      cache: {} as PhotoCache,
      photos: photoPlan,
      save: (changes) => {
        saved.push(changes);
        return Promise.resolve(true);
      },
      flush: () => {
        flushes += 1;
      },
      settle: () => Promise.resolve(true),
      getRecipe: (id) =>
        Promise.resolve({
          recipe: { id },
          opinions: [],
          notes: [],
          photos: [],
        } as unknown as RecipeDetail),
      uploadMany: (photos) => {
        smallRequests.push(photos.map((p) => p.file));
        return Promise.resolve(photos.map((_, i) => ({ hash: `h${smallRequests.length}-${i}` })));
      },
      preparePhoto: (photo) => {
        large.push(photo);
        return Promise.resolve({
          file: photo,
          thumb: new Blob(["t"]),
          width: 900,
          height: 600,
          takenAt: null,
          converted: false,
        });
      },
      now: () => Date.now(),
      wait: () => Promise.resolve(),
      onProgress: (p) => progress.push(p),
      cancelled: () => false,
      ...more,
    };
    return { ctx, saved, smallRequests, large, progress, flushes: () => flushes };
  }

  const source = async () => bytesSource(new Uint8Array(await readFile(SAMPLE)));
  const noTrash: PaprikaChoices = { updateChanged: true, trash: new Map() };

  it("saves the recipes first and sends them at once, then their photos, together as they are", async () => {
    const preview = await sample();
    const plan = planPaprika(preview, null, photoPlan);
    const run = context();
    const result = await runPaprikaImport(await source(), plan, noTrash, [], run.ctx);
    expect(result).toMatchObject({ added: 8, photosAdded: 8, photosLeft: 0, stopped: null });
    // How long each step took, and how many photos were kept as they are (U32).
    expect(result.timing).toMatchObject({ keptAsIs: 8, converted: 0 });
    expect(result.timing.totalMs).toBeGreaterThanOrEqual(result.timing.recipesMs);
    // The text in one save, sent straight away; then the photos' changes.
    const creates = run.saved[0]!.filter((c) => c.kind === "recipe" && "create" in c && c.create);
    expect(creates).toHaveLength(8);
    // Every recipe carries this run's mark, for "See your recipes" (U33).
    expect(creates.every((c) => c.kind === "recipe" && c.create?.import?.run === result.run)).toBe(
      true,
    );
    expect(run.flushes()).toBeGreaterThanOrEqual(2);
    // Paprika's 280-pixel covers are sent as they are, all in one request; none prepared.
    expect(run.smallRequests.map((r) => r.length)).toEqual([8]);
    expect(run.large).toEqual([]);
    const photos = run.saved.flat().filter((c) => c.kind === "photo");
    expect(photos).toHaveLength(8);
    // Paprika's order is the person's: Fennl never rearranges it (owner's choice 2026-12-01).
    expect(photos.every((c) => c.kind === "photo" && c.fields.arrangedBy === "person")).toBe(true);
    expect(run.progress.at(-1)).toMatchObject({
      stage: "finishing",
      recipes: { done: 8, total: 8 },
      photos: { done: 8, total: 8 },
    });
  });

  it("counts a recipe or photo only once it has reached the account (U32)", async () => {
    const plan = planPaprika(await sample(), null, photoPlan);
    // Nothing reaches the account until the last step sends it all.
    let waiting = 0;
    const run = context({
      save: (changes) => {
        waiting += changes.length;
        return Promise.resolve(true);
      },
      pending: () => waiting,
      settle: () => {
        waiting = 0;
        return Promise.resolve(true);
      },
    });
    await runPaprikaImport(await source(), plan, noTrash, [], run.ctx);
    const before = run.progress.filter((p) => p.stage !== "finishing");
    expect(before.every((p) => p.recipes.done === 0 && p.photos.done === 0)).toBe(true);
    expect(run.progress.at(-1)).toMatchObject({
      stage: "finishing",
      recipes: { done: 8, total: 8 },
      photos: { done: 8, total: 8 },
    });
  });

  it("never imports a recipe twice, and does what the person chose for those in Trash", async () => {
    const first = await sample();
    const [a, b, c, d] = first.items.map((item) => item.recipe);
    const kept = imported(a!.uid, a!.hash);
    const restore = imported(b!.uid, b!.hash, { inTrash: true });
    const fresh = imported(c!.uid, c!.hash, { inTrash: true });
    const skip = imported(d!.uid, d!.hash, { inTrash: true });
    const preview = await sample([kept, restore, fresh, skip]);
    const plan = planPaprika(preview, null, null);
    const run = context({ photos: null, cache: null });
    const result = await runPaprikaImport(
      await source(),
      plan,
      {
        updateChanged: true,
        trash: new Map([
          [b!.uid, "restore"],
          [c!.uid, "fresh"],
          [d!.uid, "skip"],
        ]),
      },
      [],
      run.ctx,
    );
    // 4 not imported before, and one fresh copy; one brought back; the rest left alone.
    expect(result).toMatchObject({ added: 5, restored: 1, stopped: null });
    const changes = run.saved.flat();
    const created = changes.filter((x) => x.kind === "recipe" && x.create);
    expect(created.map((x) => x.kind === "recipe" && x.create?.import?.externalId).sort()).toEqual(
      first.items
        .map((item) => item.uid)
        .filter((uid) => uid !== a!.uid && uid !== b!.uid && uid !== d!.uid)
        .sort(),
    );
    expect(created.some((x) => "id" in x && x.id === fresh.id)).toBe(false);
    expect(changes).toContainEqual(
      expect.objectContaining({ kind: "recipe", id: restore.id, deleted: false }),
    );
    expect(changes.some((x) => "id" in x && (x.id === kept.id || x.id === skip.id))).toBe(false);
  });

  it("stops after the step under way when cancelled; what's saved stays", async () => {
    const preview = await sample();
    const plan = planPaprika(preview, null, photoPlan);
    let saves = 0;
    const run = context({
      save: () => {
        saves += 1;
        return Promise.resolve(true);
      },
      cancelled: () => saves > 0,
    });
    const result = await runPaprikaImport(await source(), plan, noTrash, [], run.ctx);
    expect(result.stopped).toBe("cancelled");
    expect(run.smallRequests).toEqual([]);
  });

  it("sends a photo as it is only when it's small, upright and has no location", () => {
    // A JPEG header: SOI, then a frame header saying 280 by 200.
    const jpeg = (width: number, height: number) =>
      new Uint8Array([
        0xff,
        0xd8,
        0xff,
        0xc0,
        0,
        17,
        8,
        height >> 8,
        height & 255,
        width >> 8,
        width & 255,
        3,
        1,
        0x22,
        0,
        2,
        0x11,
        1,
        3,
        0x11,
        1,
        0xff,
        0xd9,
      ]);
    expect(smallAsItIs(jpeg(280, 200))).toEqual({ width: 280, height: 200, takenAt: null });
    expect(smallAsItIs(jpeg(1200, 800))).toBeNull();
    expect(smallAsItIs(new TextEncoder().encode("not a photo"))).toBeNull();
  });
});
