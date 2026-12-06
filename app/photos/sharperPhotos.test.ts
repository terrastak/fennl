import { describe, expect, it, vi } from "vitest";
import type { RecipePhoto } from "../../shared/recipe";
import type { PaprikaItem } from "../import/paprikaImport";
import type { RecipeDetail } from "../sync/dbProtocol";
import { UploadProblem } from "./addPhotos";
import {
  candidatesOf,
  sharpenOne,
  swapChanges,
  workThrough,
  type SharperDeps,
} from "./sharperPhotos";

// U44: one recipe's sharper photo, step by step, and which recipes are noted after an import.

const COVER = "c".repeat(64);
const RECIPE = "4b3f7c2e-9a1d-4e5f-8b6a-1c2d3e4f5a6b";

function photo(extra: Partial<RecipePhoto> = {}): RecipePhoto {
  return {
    id: "p1",
    recipeId: RECIPE,
    imageHash: COVER,
    role: "photo",
    width: 280,
    height: 210,
    sortOrder: 1000,
    addedByUserId: "me",
    arrangedBy: "person",
    updatedAt: "2026-12-01T00:00:00.000Z",
    deletedAt: null,
    serverSeq: 1,
    ...extra,
  };
}

function detail(photos: RecipePhoto[] = [photo()], deletedAt: string | null = null): RecipeDetail {
  return {
    recipe: { id: RECIPE, ownerUserId: "me", deletedAt },
    photos,
  } as unknown as RecipeDetail;
}

const blob = new Blob(["x"]);

function deps(over: Partial<SharperDeps> = {}) {
  const done = vi.fn(async () => undefined);
  const save = vi.fn(async () => true);
  const all: SharperDeps = {
    recipe: async () => detail(),
    fetchPhoto: async () => blob,
    cover: async () => blob,
    size: async () => ({ width: 1200, height: 900 }),
    likeness: async () => 0.999,
    upload: async () => ({ hash: "d".repeat(64), width: 1200, height: 900, takenAt: null }),
    save,
    done,
    now: () => 5,
    ...over,
  };
  if (over.done) Object.assign(all, { done: over.done });
  return { all, done: all.done as typeof done, save: all.save as typeof save };
}

const due = { recipeId: RECIPE, imageHash: COVER, site: "cdn.example.com" };

describe("sharpenOne", () => {
  it("puts the sharp photo in the cover's place", async () => {
    const { all, done, save } = deps();
    expect(await sharpenOne(due, all, () => "new")).toBe("next");
    expect(save).toHaveBeenCalledWith(
      swapChanges(
        photo(),
        { hash: "d".repeat(64), width: 1200, height: 900, takenAt: null },
        5,
        "new",
      ),
    );
    expect(done).toHaveBeenCalledWith(RECIPE, "replaced");
  });

  it("keeps Paprika's photo when the web's isn't the same picture", async () => {
    const { all, done, save } = deps({ likeness: async () => 0.3 });
    expect(await sharpenOne(due, all)).toBe("next");
    expect(save).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledWith(RECIPE, "not_same");
  });

  it("keeps Paprika's photo when the web's isn't bigger", async () => {
    const { all, done } = deps({ size: async () => ({ width: 300, height: 225 }) });
    await sharpenOne(due, all);
    expect(done).toHaveBeenCalledWith(RECIPE, "not_bigger");
  });

  it("leaves a recipe whose cover isn't Paprika's any more, without fetching", async () => {
    const fetchPhoto = vi.fn(async () => blob);
    const { all, done } = deps({
      recipe: async () => detail([photo({ imageHash: "e".repeat(64) })]),
      fetchPhoto,
    });
    await sharpenOne(due, all);
    expect(fetchPhoto).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledWith(RECIPE, "photo_gone");
  });

  it("leaves a recipe in Trash", async () => {
    const { all, done } = deps({ recipe: async () => detail([photo()], "2026-12-02T00:00:00Z") });
    await sharpenOne(due, all);
    expect(done).toHaveBeenCalledWith(RECIPE, "photo_gone");
  });

  it("goes on when the server had nothing, and pauses on a problem", async () => {
    expect(await sharpenOne(due, deps({ fetchPhoto: async () => "none" }).all)).toBe("next");
    expect(await sharpenOne(due, deps({ fetchPhoto: async () => "stop" }).all)).toBe("stop");
    expect(await sharpenOne(due, deps({ cover: async () => null }).all)).toBe("stop");
    expect(await sharpenOne(due, deps({ save: async () => false }).all)).toBe("stop");
  });

  it("pauses when the photo allowance is full, and gives up on a file that isn't a photo", async () => {
    const full = deps({
      upload: async () => {
        throw new UploadProblem("quota_full");
      },
    });
    expect(await sharpenOne(due, full.all)).toBe("stop");
    expect(full.done).not.toHaveBeenCalled();
    const bad = deps({
      upload: async () => {
        throw new UploadProblem("not_a_photo");
      },
    });
    expect(await sharpenOne(due, bad.all)).toBe("next");
    expect(bad.done).toHaveBeenCalledWith(RECIPE, "unusable");
    const unreadable = deps({ size: async () => null });
    await sharpenOne(due, unreadable.all);
    expect(unreadable.done).toHaveBeenCalledWith(RECIPE, "unusable");
  });

  it("doesn't swap when the cover was changed while uploading", async () => {
    let calls = 0;
    const { all, done, save } = deps({
      recipe: async () => (++calls < 3 ? detail() : detail([])),
    });
    await sharpenOne(due, all);
    expect(save).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledWith(RECIPE, "photo_gone");
  });
});

describe("swapChanges", () => {
  it("removes the cover and adds the photo in its spot, arranged as it was", () => {
    const [remove, add] = swapChanges(
      photo({ arrangedBy: null }),
      { hash: "d".repeat(64), width: 1200, height: 900, takenAt: null },
      5,
      "new",
    );
    expect(remove).toMatchObject({ kind: "photo", id: "p1", deleted: true });
    expect(add).toMatchObject({
      id: "new",
      create: { imageHash: "d".repeat(64), role: "photo", width: 1200, height: 900 },
      fields: { sortOrder: 1000, arrangedBy: null },
    });
  });
});

describe("candidatesOf", () => {
  const item = (uid: string, imageUrl: string | null) =>
    ({ uid, recipe: { imageUrl, pageUrl: "https://cooking.example.com/r" } }) as PaprikaItem;

  it("notes recipes whose cover is still a small copy, with the photo's address", async () => {
    const got = await candidatesOf(
      [
        item("a", "https://cdn.example.com/a.jpg"),
        item("b", null),
        item("c", "https://cdn.example.com/c.jpg"),
        item("d", "https://cdn.example.com/d.jpg"),
      ],
      (uid) => (uid === "d" ? null : `recipe-${uid}`),
      async (id) => (id === "recipe-c" ? detail([photo({ width: 1600, height: 1200 })]) : detail()),
    );
    expect(got).toEqual([
      {
        recipeId: "recipe-a",
        imageHash: COVER,
        photoUrl: "https://cdn.example.com/a.jpg",
        pageUrl: "https://cooking.example.com/r",
      },
    ]);
  });

  it("looks at the cover: the first photo", async () => {
    const got = await candidatesOf(
      [item("a", "https://cdn.example.com/a.jpg")],
      () => "recipe-a",
      async () =>
        detail([
          photo({ id: "second", imageHash: "f".repeat(64), sortOrder: 2000 }),
          photo({ id: "first", width: 2000, height: 1500, sortOrder: 500 }),
        ]),
    );
    expect(got).toEqual([]);
  });
});

describe("workThrough (owner's wishes 2026-12-06)", () => {
  const item = (n: number, site: string) => ({
    recipeId: `r${n}`,
    imageHash: COVER,
    site,
  });

  /** Records when each recipe's photo was asked for, each taking 100 ms. */
  function timed(answer: (id: string) => Blob | "none" | "busy" | "stop" = () => "none") {
    const asked: { id: string; at: number }[] = [];
    const { all } = deps({
      now: () => Date.now(),
      fetchPhoto: async (id) => {
        asked.push({ id, at: Date.now() });
        await new Promise((resolve) => setTimeout(resolve, 100));
        return answer(id);
      },
    });
    return { asked, all };
  }

  it("asks different websites at the same time, and one website once a second", async () => {
    vi.useFakeTimers({ now: 0 });
    try {
      const { asked, all } = timed();
      const run = workThrough(
        [item(1, "a.example"), item(2, "a.example"), item(3, "b.example"), item(4, "c.example")],
        all,
        () => true,
        new Map(),
      );
      await vi.advanceTimersByTimeAsync(5000);
      expect(await run).toBe("done");
      const at = Object.fromEntries(asked.map((a) => [a.id, a.at]));
      expect(at).toEqual({ r1: 0, r3: 0, r4: 0, r2: 1000 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("tries a recipe again when its website had its share, and stops after a problem", async () => {
    vi.useFakeTimers({ now: 0 });
    try {
      let turnedAway = false;
      const { asked, all } = timed((id) => {
        if (id === "r1" && !turnedAway) {
          turnedAway = true;
          return "busy";
        }
        return "none";
      });
      const run = workThrough([item(1, "a.example")], all, () => true, new Map());
      await vi.advanceTimersByTimeAsync(5000);
      await run;
      expect(asked.map((a) => [a.id, a.at])).toEqual([
        ["r1", 0],
        ["r1", 1000],
      ]);

      const stopping = timed(() => "stop");
      const stopped = workThrough(
        [item(1, "a.example"), item(2, "a.example")],
        stopping.all,
        () => true,
        new Map(),
      );
      await vi.advanceTimersByTimeAsync(5000);
      expect(await stopped).toBe("stop");
      expect(stopping.asked).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
