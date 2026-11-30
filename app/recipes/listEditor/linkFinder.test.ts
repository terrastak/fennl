import { describe, expect, it } from "vitest";
import { allRecipes, likeness, matchName, rankRecipes } from "./linkFinder";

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

  it("names a match by its title and what tells it from another of the same name", () => {
    const plain = { addedBy: null, myRating: null, totalMinutes: null, favorite: false };
    expect(
      matchName({
        ...plain,
        title: "Flaky Pie Crust",
        addedBy: "Brian",
        myRating: 5,
        totalMinutes: 75,
        categories: ["Baking › Pastry"],
        favorite: true,
      }),
    ).toBe("Flaky Pie Crust, Brian, 5 stars, 1 hr 15 min, Baking › Pastry, Favorite");
    expect(
      matchName({
        ...plain,
        title: "Flaky Pie Crust",
        addedBy: "Sarah",
        categories: ["Pies › Savory", "Make ahead"],
      }),
    ).toBe("Flaky Pie Crust, Sarah, Pies › Savory, Make ahead");
    expect(matchName({ ...plain, title: "Gravy", categories: [] })).toBe("Gravy");
  });

  it("tells apart two of the person's own recipes of the same name, with no categories", () => {
    const own = { title: "Flaky Pie Crust", addedBy: null, categories: [], favorite: false };
    const one = matchName({ ...own, myRating: 4, totalMinutes: 40 });
    const other = matchName({ ...own, myRating: 1, totalMinutes: 20 });
    expect(one).toBe("Flaky Pie Crust, 4 stars, 40 min");
    expect(other).toBe("Flaky Pie Crust, 1 star, 20 min");
  });

  it("ranks anything with an id and a title, keeping two of the same name in their order", () => {
    const cards = [
      { id: "x", title: "Flaky Pie Crust", addedBy: "Brian" },
      { id: "y", title: "Flaky Pie Crust", addedBy: "Sarah" },
    ];
    expect(rankRecipes(cards, "1 batch Flaky Pie Crust", "crust").map((r) => r.id)).toEqual([
      "x",
      "y",
    ]);
  });

  it("Show all: every recipe that can be linked, A to Z, narrowed by what's typed", () => {
    const allowed = (id: string) => id !== "e";
    expect(allRecipes(recipes, "", allowed).map((r) => r.title)).toEqual([
      "Chicken Stock",
      "Flaky Pie Crust",
      "Herb Butter",
      "Pie Crust (all-butter)",
    ]);
    expect(allRecipes(recipes, " CRUST ", allowed).map((r) => r.id)).toEqual(["a", "b"]);
    expect(allRecipes(recipes, "gravy", allowed)).toEqual([]);
    // Many recipes: no limit (the finder shows them a page at a time).
    const many = Array.from({ length: 300 }, (_, i) => ({ id: `r${i}`, title: `Recipe ${i}` }));
    expect(allRecipes(many, "")).toHaveLength(300);
  });

  it("Show all stays quick with thousands of recipes", () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({
      id: `r${i}`,
      title: `${["Lemon", "Apple", "Chicken", "Beef"][i % 4]} recipe ${(i * 7919) % 5000}`,
    }));
    const started = performance.now();
    expect(allRecipes(many, "")).toHaveLength(5000);
    expect(allRecipes(many, "lemon")).toHaveLength(1250);
    expect(rankRecipes(many, "2 cups chicken stock", "")).toHaveLength(6);
    // A generous bound (a few milliseconds on a laptop), so a slow test machine still passes.
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
