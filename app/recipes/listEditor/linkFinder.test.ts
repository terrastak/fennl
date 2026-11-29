import { describe, expect, it } from "vitest";
import { likeness, rankRecipes } from "./linkFinder";

const recipes = [
  { id: "a", title: "Flaky Pie Crust" },
  { id: "b", title: "Pie Crust (all-butter)" },
  { id: "c", title: "Chicken Stock" },
  { id: "d", title: "Herb Butter" },
  { id: "e", title: "Gravy" },
];

describe("linkFinder", () => {
  it("scores a title by the words the line has", () => {
    expect(likeness("Flaky Pie Crust", "1 batch Flaky Pie Crust")).toBe(3);
    expect(likeness("Chicken Stock", "2 cups chicken stock")).toBe(2);
    expect(likeness("Gravy", "2 cups chicken stock")).toBe(0);
  });

  it("offers the best matches for the line first, with nothing typed", () => {
    expect(rankRecipes(recipes, "Roll out the Flaky Pie Crust", "").map((r) => r.id)).toEqual([
      "a",
      "b",
    ]);
    expect(rankRecipes(recipes, "1 egg, beaten", "")).toEqual([]);
  });

  it("offers the recipes whose titles have what's typed", () => {
    expect(rankRecipes(recipes, "1 egg, beaten", "butter").map((r) => r.id)).toEqual(["d", "b"]);
    expect(
      rankRecipes(recipes, "Melt the butter for the pie crust", "butter").map((r) => r.id),
    ).toEqual(["b", "d"]);
  });

  it("never offers a recipe that isn't allowed (itself, or one making a loop)", () => {
    expect(
      rankRecipes(recipes, "1 batch Flaky Pie Crust", "", (id) => id !== "a").map((r) => r.id),
    ).toEqual(["b"]);
  });
});
