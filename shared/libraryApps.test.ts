import { gzipSync, strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { readCroutonRecipe, amountText } from "./crouton";
import { recogniseFile, HEAD_BYTES } from "./importKinds";
import { readLibraryRecipe } from "./libraryRecipe";
import { readMelaRecipe } from "./mela";
import type { PaprikaRecipe } from "./paprika";
import { bytesSource, paprikaEntries, readPaprikaEntry } from "./paprikaFile";

// Mela and Crouton libraries (U57). No real exports were found to test with, so these recipes are
// written here, in each app's format as documented (docs/research/2026-12-08-recipe-app-formats.md).

// A 1×1 PNG.
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const MELA = {
  id: "mela-1",
  title: "Lemon **Bars**",
  text: "Bright and [tart](https://example.com/why).",
  images: [PNG, PNG],
  categories: ["Desserts", "desserts", "Baking"],
  yield: "16 bars",
  prepTime: "20 mins",
  cookTime: "1hour",
  totalTime: "",
  ingredients: "# Crust\n1 cup flour\n½ cup butter\n\n# Filling\n3 eggs\n1 cup sugar",
  instructions: "Heat the oven.\nPress the crust into the pan.\n# Filling\nWhisk and pour.",
  notes: "# Storing\nKeeps 3 days.",
  nutrition: "**Calories** 180",
  link: "https://example.com/lemon-bars",
  favorite: true,
  wantToCook: false,
  date: 700000000,
};

const CROUTON = {
  uuid: "crouton-1",
  name: "Tomato Soup",
  serves: 4,
  duration: 15,
  cookingDuration: 30,
  webLink: "https://example.com/soup",
  sourceName: "Example Kitchen",
  senderName: "Someone's MacBook",
  notes: "Freezes well.",
  neutritionalInfo: "Calories: 120",
  tags: ["Soups", { name: "Winter" }],
  images: [PNG],
  ingredients: [
    {
      order: 2,
      ingredient: { name: "tomatoes" },
      quantity: { amount: 800, quantityType: "GRAMS" },
    },
    { order: 1, ingredient: { name: "The soup" }, quantity: { quantityType: "SECTION" } },
    {
      order: 3,
      ingredient: { name: "olive oil" },
      quantity: { amount: 1.5, quantityType: "TABLESPOON" },
    },
    { order: 4, ingredient: { name: "onion" }, quantity: { amount: 1, quantityType: "ITEM" } },
    { order: 5, ingredient: { name: "salt" } },
  ],
  steps: [
    { order: 2, step: "Soften the onion in the oil." },
    { order: 1, step: "Cooking", isSection: true },
    { order: 3, step: "Add the tomatoes and simmer." },
  ],
};

const recipe = (result: PaprikaRecipe | { problem: string }): PaprikaRecipe => {
  if ("problem" in result) throw new Error(result.problem);
  return result;
};
const lines = (r: PaprikaRecipe, list: "ingredients" | "directions") =>
  (r.draft.fields[list]?.value ?? []).map((l) => (l.heading ? `# ${l.text}` : l.text));

describe("Mela recipes", () => {
  it("reads every field Fennl keeps", () => {
    const r = recipe(readMelaRecipe(MELA, "Lemon Bars.melarecipe"));
    const f = r.draft.fields;
    expect(r.app).toBe("mela");
    expect(r.uid).toBe("mela-1");
    expect(f.title?.value).toBe("Lemon Bars");
    expect(f.description?.value).toBe("Bright and tart.");
    expect(lines(r, "ingredients")).toEqual([
      "# Crust",
      "1 cup flour",
      "½ cup butter",
      "# Filling",
      "3 eggs",
      "1 cup sugar",
    ]);
    expect(lines(r, "directions")).toEqual([
      "Heat the oven.",
      "Press the crust into the pan.",
      "# Filling",
      "Whisk and pour.",
    ]);
    expect(f.notes?.value).toBe("Storing:\nKeeps 3 days.");
    expect(f.times?.value.prep.minutes).toBe(20);
    expect(f.times?.value.cook.minutes).toBe(60);
    expect(f.times?.value.total.minutes).toBeNull();
    expect(f.servings?.value).toEqual({ count: null, yield: "16 bars" });
    expect(f.source?.value).toMatchObject({
      kind: "website",
      url: "https://example.com/lemon-bars",
    });
    expect(f.nutrition?.value).toBeTruthy();
    expect(r.categories).toEqual([["Desserts"], ["Baking"]]);
    expect(r.favorite).toBe(true);
    expect(r.createdAt).toBe(new Date((978_307_200 + 700_000_000) * 1000).toISOString());
    // The same photo twice is kept once.
    expect(r.photos).toHaveLength(1);
    expect(r.photos[0]?.name).toBe("photo-1.png");
    expect(r.draft.source).toBe("mela");
  });

  it("keeps a link that isn't a web address as the source's name", () => {
    const r = recipe(readMelaRecipe({ ...MELA, link: "Grandma's card" }));
    expect(r.draft.fields.source?.value).toMatchObject({ kind: "other", name: "Grandma's card" });
  });

  it("changes its fingerprint when the recipe changes, not when the heart does", () => {
    const hash = recipe(readMelaRecipe(MELA)).hash;
    expect(recipe(readMelaRecipe({ ...MELA, favorite: false })).hash).toBe(hash);
    expect(recipe(readMelaRecipe({ ...MELA, notes: "Changed" })).hash).not.toBe(hash);
    expect(recipe(readMelaRecipe({ ...MELA, images: [] })).hash).not.toBe(hash);
  });

  it("says why a recipe can't be read", () => {
    expect(readMelaRecipe([])).toEqual({ problem: "not_json" });
    expect(readMelaRecipe({ ...MELA, id: "" })).toEqual({ problem: "no_id" });
    expect(readMelaRecipe({ ...MELA, title: " " })).toEqual({ problem: "no_title" });
    expect(readMelaRecipe({ ...MELA, ingredients: "", instructions: "" })).toEqual({
      problem: "no_ingredients_or_directions",
    });
  });
});

describe("Crouton recipes", () => {
  it("reads every field Fennl keeps, in Crouton's order", () => {
    const r = recipe(readCroutonRecipe(CROUTON, "Tomato Soup.crumb"));
    const f = r.draft.fields;
    expect(r.app).toBe("crouton");
    expect(f.title?.value).toBe("Tomato Soup");
    expect(lines(r, "ingredients")).toEqual([
      "# The soup",
      "800 g tomatoes",
      "1½ Tbsp olive oil",
      "1 onion",
      "salt",
    ]);
    expect(lines(r, "directions")).toEqual([
      "# Cooking",
      "Soften the onion in the oil.",
      "Add the tomatoes and simmer.",
    ]);
    // Shorter than the cooking, so it's the preparation.
    expect(f.times?.value.prep.minutes).toBe(15);
    expect(f.times?.value.cook.minutes).toBe(30);
    expect(f.times?.value.total.minutes).toBeNull();
    expect(f.servings?.value).toEqual({ count: 4, yield: null });
    expect(f.source?.value).toMatchObject({
      kind: "website",
      url: "https://example.com/soup",
      name: "Example Kitchen",
    });
    expect(f.notes?.value).toBe("Freezes well.");
    expect(r.categories).toEqual([["Soups"], ["Winter"]]);
    expect(r.photos).toHaveLength(1);
    expect(r.draft.source).toBe("crouton");
  });

  it("reads a duration as long as the cooking or longer as the whole time", () => {
    const r = recipe(readCroutonRecipe({ ...CROUTON, duration: 45 }));
    expect(r.draft.fields.times?.value.total.minutes).toBe(45);
    expect(r.draft.fields.times?.value.prep.minutes).toBeNull();
  });

  it("never keeps the computer's name, nor lets it change the fingerprint", () => {
    const r = recipe(readCroutonRecipe(CROUTON));
    expect(JSON.stringify(r)).not.toContain("MacBook");
    expect(recipe(readCroutonRecipe({ ...CROUTON, senderName: "Other" })).hash).toBe(r.hash);
    expect(recipe(readCroutonRecipe({ ...CROUTON, serves: 6 })).hash).not.toBe(r.hash);
  });

  it("writes amounts as cooks do", () => {
    expect(amountText(2)).toBe("2");
    expect(amountText(0.5)).toBe("½");
    expect(amountText(1.25)).toBe("1¼");
    expect(amountText(0.333)).toBe("⅓");
  });

  it("says why a recipe can't be read", () => {
    expect(readCroutonRecipe({ ...CROUTON, uuid: "" })).toEqual({ problem: "no_id" });
    expect(readCroutonRecipe({ ...CROUTON, ingredients: [], steps: [] })).toEqual({
      problem: "no_ingredients_or_directions",
    });
  });
});

const json = (value: unknown) => strToU8(JSON.stringify(value));
const facts = (name: string, bytes: Uint8Array) => ({
  name,
  type: "",
  size: bytes.length,
  head: bytes.subarray(0, HEAD_BYTES),
});

describe("library files", () => {
  it("are told apart by their ending or, for a plain zip, by what it holds", () => {
    const crouton = zipSync({ "Recipes/": new Uint8Array(), "Recipes/Soup.crumb": json(CROUTON) });
    const mela = zipSync({ "Lemon Bars.melarecipe": json(MELA) });
    const photos = zipSync({ "a.jpg": new Uint8Array([1, 2, 3]) });
    expect(recogniseFile(facts("Crouton Recipes.zip", crouton)).kind).toBe("crouton");
    expect(recogniseFile(facts("Export.zip", mela)).kind).toBe("mela");
    expect(recogniseFile(facts("Recipes.melarecipes", mela)).kind).toBe("mela");
    expect(recogniseFile(facts("Soup.crumb", json(CROUTON))).kind).toBe("crouton");
    expect(recogniseFile(facts("Bars.melarecipe", json(MELA))).kind).toBe("mela");
    expect(recogniseFile(facts("Photos.zip", photos)).kind).not.toBe("crouton");
  });

  it("are read one recipe at a time, from a zip or a single file", async () => {
    const read = async (app: "mela" | "crouton", name: string, bytes: Uint8Array) => {
      const source = bytesSource(bytes);
      const { recipes: entries } = await paprikaEntries(source, app, name);
      return Promise.all(
        entries.map(async (entry) =>
          recipe(readLibraryRecipe(app, await readPaprikaEntry(source, entry, app), entry.name)),
        ),
      );
    };
    const two = zipSync({
      "a.melarecipe": json(MELA),
      "b.melarecipe": json({ ...MELA, id: "mela-2" }),
      "notes.txt": strToU8("not a recipe"),
    });
    expect((await read("mela", "All.melarecipes", two)).map((r) => r.uid)).toEqual([
      "mela-1",
      "mela-2",
    ]);
    expect((await read("mela", "One.melarecipe", json(MELA))).map((r) => r.uid)).toEqual([
      "mela-1",
    ]);
    const crouton = zipSync({ "Recipes/Soup.crumb": json(CROUTON) });
    expect((await read("crouton", "Crouton.zip", crouton)).map((r) => r.uid)).toEqual([
      "crouton-1",
    ]);
    // A gzipped entry is read as well (Paprika's way), in case an app does the same.
    const gz = zipSync({ "Soup.crumb": gzipSync(json(CROUTON)) });
    expect((await read("crouton", "Crouton.zip", gz)).map((r) => r.uid)).toEqual(["crouton-1"]);
  });
});
