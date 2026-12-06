import { describe, expect, it } from "vitest";
import type { RecipeSummary } from "../sync/dbProtocol";
import { isSortBy, sortRecipes } from "./listSort";

const recipe = (title: string, more: Partial<RecipeSummary> = {}): RecipeSummary => ({
  id: title,
  title,
  ownerUserId: "me",
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
  totalMinutes: null,
  categories: [],
  addedBy: null,
  myRating: null,
  favorite: false,
  cover: null,
  prepMinutes: null,
  cookMinutes: null,
  servings: null,
  sourceName: null,
  hasNutrition: false,
  lastMadeOn: null,
  importRun: null,
  ...more,
});

// Already in A to Z, as the device's copy hands them over.
const list = [
  recipe("Apple Pie", { totalMinutes: 90, myRating: 4, lastMadeOn: "2026-11-01" }),
  recipe("Banana Bread", { totalMinutes: 60, myRating: 5 }),
  recipe("Chili", { totalMinutes: 60, myRating: 0, lastMadeOn: "2026-06-01" }),
  recipe("Dal", { myRating: 5, lastMadeOn: "2026-11-01" }),
  recipe("Eggs", { totalMinutes: 10 }),
];
const titles = (recipes: RecipeSummary[]) => recipes.map((r) => r.title);

describe("the recipe list's orders (U43 part 2)", () => {
  it("quickest first, those with no time after, A to Z among ties", () => {
    expect(titles(sortRecipes(list, "time"))).toEqual([
      "Eggs",
      "Banana Bread",
      "Chili",
      "Apple Pie",
      "Dal",
    ]);
  });

  it("best rated first, those without stars after", () => {
    expect(titles(sortRecipes(list, "rating"))).toEqual([
      "Banana Bread",
      "Dal",
      "Apple Pie",
      "Chili",
      "Eggs",
    ]);
  });

  it("made longest ago first, never made after", () => {
    expect(titles(sortRecipes(list, "made"))).toEqual([
      "Chili",
      "Apple Pie",
      "Dal",
      "Banana Bread",
      "Eggs",
    ]);
  });

  it("A to Z as handed over", () => {
    expect(sortRecipes(list, "title")).toBe(list);
    expect(isSortBy("made")).toBe(true);
    expect(isSortBy("calories")).toBe(false);
  });
});
