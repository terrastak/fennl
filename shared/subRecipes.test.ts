import { describe, expect, it } from "vitest";
import type { DirectionStep, IngredientLine } from "./recipe";
import {
  MAX_LINK_DEPTH,
  linkView,
  linkedIds,
  reachable,
  recipeLinkIds,
  wouldLoop,
  type LinkedRecipe,
} from "./subRecipes";

// Phase F3: linked sub-recipes.

const line = (
  text: string,
  linkedRecipeId: string | null = null,
  heading = false,
): IngredientLine => ({
  id: text,
  text,
  heading,
  linkedRecipeId,
});

const recipe = (id: string, status: LinkedRecipe["status"] = "ok"): LinkedRecipe => ({
  id,
  title: id,
  status,
  servings: null,
  ingredients: [],
  directions: [],
});

describe("links", () => {
  it("lists the recipes a list links to, once each, never from a heading", () => {
    expect(
      linkedIds([
        line("For the sauce:", "x", true),
        line("1 cup BBQ sauce", "bbq"),
        line("2 lb ribs"),
        line("more BBQ sauce", "bbq"),
        line("1 cup rub", "rub"),
      ]),
    ).toEqual(["bbq", "rub"]);
  });

  it("follows links as far as they go, or only so deep", () => {
    const links: Record<string, string[]> = { a: ["b"], b: ["c", "d"], c: ["e"], d: [], e: [] };
    const linksOf = (id: string) => links[id] ?? [];
    expect([...reachable("a", linksOf)].sort()).toEqual(["b", "c", "d", "e"]);
    expect([...reachable("a", linksOf, 2)].sort()).toEqual(["b", "c", "d"]);
  });

  it("refuses a link that would go round in a circle", () => {
    const links: Record<string, string[]> = { ribs: ["bbq"], bbq: ["rub"], rub: [] };
    const linksOf = (id: string) => links[id] ?? [];
    // The rub linking to the ribs would make ribs → BBQ sauce → rub → ribs.
    expect(wouldLoop("rub", "ribs", linksOf)).toBe(true);
    expect(wouldLoop("rub", "bbq", linksOf)).toBe(true);
    expect(wouldLoop("ribs", "ribs", linksOf)).toBe(true);
    expect(wouldLoop("ribs", "rub", linksOf)).toBe(false);
    // A circle already in the data (made on two devices at once) doesn't hang the check.
    const circle: Record<string, string[]> = { a: ["b"], b: ["a"] };
    expect(wouldLoop("c", "a", (id) => circle[id] ?? [])).toBe(false);
  });
});

describe("links from steps (U27)", () => {
  const step = (
    text: string,
    linkedRecipeId: string | null = null,
    heading = false,
  ): DirectionStep => ({
    id: text,
    text,
    heading,
    linkedRecipeId,
  });

  it("lists a recipe's links from its ingredients, then its steps, each once", () => {
    expect(
      recipeLinkIds({
        ingredients: [line("1 cup BBQ sauce", "bbq"), line("2 lb ribs")],
        directions: [
          step("Make the rub.", "rub"),
          step("For serving", "slaw", true),
          step("Brush on the sauce.", "bbq"),
          step("Serve with the slaw.", "slaw"),
        ],
      }),
    ).toEqual(["bbq", "rub", "slaw"]);
    expect(recipeLinkIds({ ingredients: [], directions: [step("Stir.")] })).toEqual([]);
  });

  it("refuses a circle made through a step", () => {
    // Ribs' step links to the herb butter; the butter's ingredient linking back would be a circle.
    const recipes: Record<string, { ingredients: IngredientLine[]; directions: DirectionStep[] }> =
      {
        ribs: { ingredients: [], directions: [step("Make the herb butter.", "butter")] },
        butter: { ingredients: [line("1 cup herbs", "herbs")], directions: [] },
        herbs: { ingredients: [], directions: [] },
      };
    const linksOf = (id: string) => {
      const r = recipes[id];
      return r ? recipeLinkIds(r) : [];
    };
    expect(wouldLoop("butter", "ribs", linksOf)).toBe(true);
    expect(wouldLoop("herbs", "ribs", linksOf)).toBe(true);
    expect(wouldLoop("ribs", "herbs", linksOf)).toBe(false);
  });
});

describe("showing a link", () => {
  const found: Record<string, LinkedRecipe> = {
    bbq: recipe("bbq"),
    old: recipe("old", "trash"),
    lost: recipe("lost", "gone"),
  };
  const find = (id: string) => found[id];

  it("shows the recipe, says when it's in Trash, and when it's gone", () => {
    expect(linkView("bbq", ["ribs"], find)).toEqual({ kind: "recipe", recipe: found.bbq });
    expect(linkView("old", ["ribs"], find)).toEqual({ kind: "recipe", recipe: found.old });
    expect(linkView("lost", ["ribs"], find)).toEqual({ kind: "gone" });
    expect(linkView("never-here", ["ribs"], find)).toEqual({ kind: "gone" });
  });

  it("never goes round in a circle, and stops a few levels down", () => {
    expect(linkView("bbq", ["ribs", "bbq", "rub"], find).kind).toBe("loop");
    const path = Array.from({ length: MAX_LINK_DEPTH }, (_, i) => `level-${i}`);
    expect(linkView("bbq", path, find).kind).toBe("recipe");
    expect(linkView("bbq", [...path, "one-more"], find).kind).toBe("deep");
  });
});

describe("links in notes (U28)", () => {
  it("counts the recipe's notes and its signed notes, only links matching a line", () => {
    expect(
      recipeLinkIds(
        {
          ingredients: [line("1 cup BBQ sauce", "bbq")],
          directions: [],
          notes: "Serve with the slaw.\nGood with bbq too.",
          noteLinks: [
            { text: "Serve with the slaw.", recipeId: "slaw" },
            { text: "Good with bbq too.", recipeId: "bbq" },
            { text: "A line that isn't there any more at all", recipeId: "lost" },
          ],
        },
        [
          {
            text: "Try it with cornbread.",
            links: [{ text: "Try it with cornbread.", recipeId: "bread" }],
          },
          { text: "No links here." },
        ],
      ),
    ).toEqual(["bbq", "slaw", "bread"]);
  });

  it("refuses a circle made through a note", () => {
    const recipes: Record<
      string,
      {
        ingredients: IngredientLine[];
        directions: DirectionStep[];
        notes: string;
        noteLinks: { text: string; recipeId: string }[] | null;
      }
    > = {
      pie: {
        ingredients: [],
        directions: [],
        notes: "Serve with the gravy.",
        noteLinks: [{ text: "Serve with the gravy.", recipeId: "gravy" }],
      },
      gravy: { ingredients: [], directions: [], notes: "", noteLinks: null },
    };
    const linksOf = (id: string) => {
      const r = recipes[id];
      return r ? recipeLinkIds(r) : [];
    };
    expect(wouldLoop("gravy", "pie", linksOf)).toBe(true);
    expect(wouldLoop("pie", "gravy", linksOf)).toBe(false);
  });
});
