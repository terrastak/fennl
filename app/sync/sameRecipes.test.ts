import { describe, expect, it } from "vitest";
import type { RecipeSummary } from "./dbProtocol";
import { keepSame } from "./sameRecipes";

const recipe = (id: string, title = id): RecipeSummary => ({
  id,
  title,
  ownerUserId: "me",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  totalMinutes: null,
  categories: ["Soups"],
  addedBy: null,
  myRating: null,
  favorite: false,
  cover: { hash: `h-${id}`, width: 10, height: 10 },
  prepMinutes: null,
  cookMinutes: null,
  servings: null,
  sourceName: null,
  hasNutrition: false,
  lastMadeOn: null,
  importRun: null,
});

describe("the recipe list read again (U34)", () => {
  it("is the same list when nothing changed", () => {
    const before = [recipe("a"), recipe("b")];
    expect(keepSame(before, [recipe("a"), recipe("b")])).toBe(before);
  });

  it("keeps the recipes that didn't change, and takes the one that did", () => {
    const before = [recipe("a"), recipe("b"), recipe("c")];
    const after = keepSame(before, [recipe("a"), recipe("b", "Better"), recipe("c"), recipe("d")]);
    expect(after).not.toBe(before);
    expect(after[0]).toBe(before[0]);
    expect(after[1]?.title).toBe("Better");
    expect(after[2]).toBe(before[2]);
    expect(after[3]?.id).toBe("d");
  });
});
