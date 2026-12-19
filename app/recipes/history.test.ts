import { describe, expect, it } from "vitest";
import { emptyRecipeContent, type RecipeContent } from "../../shared/recipe";
import type { RecipeVersion } from "../../shared/versions";
import {
  diffLines,
  differingParts,
  historyRows,
  partsText,
  restoreVersionChanges,
  restoredFrom,
  restoredText,
  whenText,
} from "./history";

const NOW = new Date(2026, 11, 9, 10, 31).getTime();
const HOUR = 3_600_000;
const lines = (...texts: string[]) =>
  texts.map((text, i) => ({ id: `l${i}`, text, heading: false }));
const content = (over: Partial<RecipeContent> = {}): RecipeContent => ({
  ...emptyRecipeContent(),
  title: "Chili",
  ...over,
});
let n = 0;
function version(
  c: RecipeContent,
  kept: number,
  extra: Partial<RecipeVersion["snapshot"]> = {},
): RecipeVersion {
  return {
    id: `v${++n}`,
    recipeId: "r1",
    reason: "edit",
    createdAt: new Date(kept).toISOString(),
    authorUserId: "brian",
    snapshot: { content: c, opinion: null, ...extra },
  };
}
const nameOf = (id: string) => ({ brian: "You", sarah: "Sarah" })[id] ?? null;
const recipe = {
  createdAt: new Date(NOW - 40 * 24 * HOUR).toISOString(),
  ownerUserId: "brian",
  import: null,
};

describe("version history (G2)", () => {
  it("names the parts that differ", () => {
    expect(partsText(["ingredients", "directions"])).toBe("Ingredients and Directions");
    expect(partsText(["title", "servings", "categories"])).toBe(
      "the title, Serves and the categories",
    );
    expect(partsText(["title", "notes", "times", "source"])).toBe("4 parts");
    expect(differingParts(content(), content({ title: "Chili!" }), ["a"], ["a"])).toEqual([
      "title",
    ]);
    expect(differingParts(content(), content(), ["a"], ["b"])).toEqual(["categories"]);
  });

  it("says when: today, yesterday, a date", () => {
    expect(whenText(NOW - HOUR, NOW)).toMatch(/^Today, /);
    expect(whenText(NOW - 24 * HOUR, NOW)).toMatch(/^Yesterday, /);
    expect(whenText(new Date(2026, 11, 2, 9, 40).getTime(), NOW)).toMatch(/^Dec 2, /);
    expect(whenText(new Date(2025, 11, 2).getTime(), NOW)).toBe("Dec 2, 2025");
  });

  it("lists the versions newest first, each saying who changed what", () => {
    const old = version(content(), NOW - 10 * 24 * HOUR, {
      fieldTimes: { title: Date.parse(recipe.createdAt) },
      fieldBy: { title: "brian" },
    });
    const sarahs = version(content({ ingredients: lines("2 lb beef") }), NOW - 24 * HOUR, {
      fieldTimes: { title: Date.parse(recipe.createdAt), ingredients: NOW - 30 * HOUR },
      fieldBy: { title: "brian", ingredients: "sarah" },
    });
    const rows = historyRows([old, sarahs], recipe, nameOf, NOW);
    expect(rows.map((r) => r.what)).toEqual(["Sarah changed Ingredients", "You added it"]);
    expect(rows[0]?.who).toBe("Sarah"); // Once older versions have gone (U66), the oldest left isn't the recipe as it was added.
    expect(historyRows([old], recipe, nameOf, NOW, true)[0]?.what).toBe("You changed it");
  });

  it("says when the recipe now was restored from an earlier version", () => {
    const first = version(content({ title: "Chili" }), NOW - 5 * 24 * HOUR);
    const second = version(content({ title: "Dave's Chili" }), NOW - HOUR);
    const rows = historyRows([first, second], recipe, nameOf, NOW);
    const restored = restoredFrom(rows, content({ title: "Chili" }), undefined);
    expect(restored?.row.version.id).toBe(first.id);
    expect(restoredText(restored!, NOW)).toMatch(/^The version from Dec \d+, restored today$/);
    expect(restoredFrom(rows, content({ title: "Something new" }), undefined)).toBeNull();
  });

  it("compares lists line by line, now's lines first", () => {
    expect(diffLines(["a", "b", "c"], ["a", "x", "c"])).toEqual([
      { text: "a", kind: "same" },
      { text: "b", kind: "now" },
      { text: "x", kind: "then" },
      { text: "c", kind: "same" },
    ]);
  });

  it("restores the words and the categories that still exist", () => {
    const v = version(content({ title: "Chili" }), NOW - HOUR, {
      categories: ["keep", "gone", "add"],
    });
    const changes = restoreVersionChanges(
      "r1",
      content({ title: "New" }),
      ["keep", "drop"],
      v,
      (id) => id !== "gone",
      "brian",
      NOW,
    );
    expect(changes).toEqual([
      { kind: "recipe", id: "r1", fields: { title: "Chili" }, changedAt: NOW },
      { kind: "recipeCategory", recipeId: "r1", categoryId: "add", deleted: false, changedAt: NOW },
      { kind: "recipeCategory", recipeId: "r1", categoryId: "drop", deleted: true, changedAt: NOW },
    ]);
  });
});
