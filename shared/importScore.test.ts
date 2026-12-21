import { describe, expect, it } from "vitest";
import { emptyRecipeContent, type RecipeContent } from "./recipe";
import { ingredientsFromText, directionsFromText } from "./recipeLines";
import {
  linesScore,
  matchRecipes,
  measures,
  normalize,
  scoreRecipe,
  textScore,
} from "./importScore";

const lines = (...texts: string[]) => texts.map((text) => ({ text, heading: false }));

function recipe(
  fields: Partial<RecipeContent> & { ingredientText?: string; directionText?: string },
) {
  const { ingredientText, directionText, ...rest } = fields;
  return {
    ...emptyRecipeContent(),
    ...(ingredientText ? { ingredients: ingredientsFromText(ingredientText, []) } : {}),
    ...(directionText ? { directions: directionsFromText(directionText, []) } : {}),
    ...rest,
  };
}

describe("normalizing text", () => {
  it("forgives what doesn't matter to a cook", () => {
    expect(normalize("  1½ Cups  FLOUR, sifted. ")).toBe("1 1/2 cups flour, sifted");
    expect(normalize("• ½ cup sugar")).toBe("1/2 cup sugar");
    expect(normalize("Step 2: Don’t stir")).toBe("don't stir");
    expect(normalize("3) Bake 10–12 minutes")).toBe("bake 10-12 minutes");
    // Some pages run the step number into the text.
    expect(normalize("Step 1Spread out the bread")).toBe("spread out the bread");
    expect(normalize("Steps vary by oven")).toBe("steps vary by oven");
  });
});

describe("text scores", () => {
  it("is 1 for the same text, and lower the more it differs", () => {
    expect(textScore("Walnut Cherry Cake", "walnut cherry cake")).toBe(1);
    expect(textScore("Walnut Cherry Cake", "Walnut Cheny Cake")).toBeGreaterThan(0.85);
    expect(textScore("Walnut Cherry Cake", "Sugar Butter Balls")).toBeLessThan(0.4);
    expect(textScore("", "")).toBe(1);
    expect(textScore("Something", "")).toBe(0);
  });
});

describe("line lists", () => {
  it("counts exact, missing and extra lines", () => {
    const { score, counts } = linesScore(
      lines("1 cup butter", "1/2 cup sugar", "2 1/4 cup flour"),
      lines("1 cup butter", "2 1/4 cups flour", "a pinch of salt"),
    );
    expect(counts).toEqual({
      expected: 3,
      found: 3,
      exact: 1,
      wrongAmounts: 0,
      missing: 1,
      extra: 1,
    });
    expect(score).toBeGreaterThan(0.6);
    expect(score).toBeLessThan(0.67);
  });

  it("doesn't care about order, and halves a heading taken for a line", () => {
    expect(linesScore(lines("a b c", "d e f"), lines("d e f", "a b c")).score).toBe(1);
    const heading = linesScore(
      [{ text: "For the sauce:", heading: true }],
      [{ text: "For the sauce:", heading: false }],
    );
    expect(heading.score).toBe(0.5);
  });

  it("is 1 for two empty lists", () => {
    expect(linesScore([], []).score).toBe(1);
  });

  it("never counts a line with the wrong amount as exact, however long (2026-12-21)", () => {
    const long = (amount: string) =>
      `${amount} teaspoon Diamond Crystal kosher salt, or 1/2 teaspoon Morton kosher salt, plus more`;
    // One character apart: the words alone scored this 0.99, "exact".
    expect(textScore(long("3/4"), long("1/4"))).toBeGreaterThan(0.98);
    const wrong = linesScore(lines(long("¾")), lines(long("1/4")));
    expect(wrong.counts).toMatchObject({ exact: 0, wrongAmounts: 1, missing: 0 });
    expect(wrong.score).toBeLessThan(0.5);
    // A teaspoon read as a tablespoon: "t" and "T" are different units.
    expect(linesScore(lines("1/2 tsp salt"), lines("1/2 Tbsp salt")).counts.wrongAmounts).toBe(1);
    // The same amount written another way is still exact.
    const same = linesScore(
      lines("½ t salt", "2 T sugar", "1 1/4 C milk"),
      lines("1/2 tsp salt", "2 Tbsp sugar", "1 1/4 cups milk"),
    );
    expect(same.counts).toMatchObject({ wrongAmounts: 0 });
    // A step split in two, or a line that lost one of its amounts, isn't a wrong amount.
    const split = linesScore(
      lines("Spread it out. Bake for 35-40 minutes.", "1 large egg + 1 large egg yolk"),
      lines("Spread it out.", "1 large egg yolk"),
    );
    expect(split.counts.wrongAmounts).toBe(0);
    expect(linesScore(lines("2 Tbsp butter"), lines("2 lb butter")).counts.wrongAmounts).toBe(1);
  });
});

describe("amounts in a line", () => {
  it("reads numbers with their units, whatever the spelling", () => {
    expect(measures("1½ cups flour")).toEqual(["1.5 cup"]);
    expect(measures("1 1/2 c. flour")).toEqual(["1.5 cup"]);
    expect(measures("½ t salt")).toEqual(["0.5 tsp"]);
    expect(measures("2 T sugar")).toEqual(["2 tbsp"]);
    expect(measures("2 Tbs sugar")).toEqual(["2 tbsp"]);
    expect(measures("2 large eggs")).toEqual(["2"]);
    expect(measures("Bake at 350° for 10 to 12 minutes")).toEqual(["10", "12", "350"]);
    expect(measures("1 cup (240 ml) milk")).toEqual(["1 cup", "240 ml"]);
    expect(measures("a pinch of salt")).toEqual([]);
    expect(measures("two cups of flour")).toEqual(["2 cup"]);
    expect(measures("half a cup of sugar")).toEqual(["0.5 cup"]);
    expect(measures("a large egg")).toEqual([]);
  });
});

describe("scoring a recipe", () => {
  const expected = {
    title: "Sugar Butter Balls",
    ingredients: ["1 cup butter", "1 tsp. vanilla", "1/2 tsp. salt"],
    directions: ["Mix butter, sugar and vanilla, sift flour and salt, add nuts."],
    servings: { count: 48, yield: "4 doz." },
    times: { total: null },
  };

  it("scores only the fields the correct answer gives", () => {
    const score = scoreRecipe(
      expected,
      recipe({
        title: "Sugar Butter Balls",
        ingredientText: "1 cup butter\n1 tsp. vanilla\n½ tsp. salt",
        directionText: "Mix butter, sugar and vanilla, sift flour and salt, add nuts.",
        servings: { count: 48, yield: "4 doz." },
        description: "Anything at all",
      }),
    );
    expect(score.fields).toEqual({
      title: 1,
      description: null,
      ingredients: 1,
      directions: 1,
      times: 1,
      servings: 1,
      notes: null,
      source: null,
    });
    expect(score.overall).toBe(1);
  });

  it("counts what's wrong", () => {
    const score = scoreRecipe(
      expected,
      recipe({
        title: "Sugar Butter Bals",
        ingredientText: "1 cup butter",
        servings: { count: 4, yield: "4 doz." },
        times: {
          prep: { minutes: null, text: null },
          cook: { minutes: null, text: null },
          total: { minutes: 20, text: null },
        },
      }),
    );
    expect(score.fields.ingredients).toBeCloseTo(1 / 3);
    expect(score.fields.directions).toBe(0);
    expect(score.fields.servings).toBe(0.5);
    expect(score.fields.times).toBe(0);
    expect(score.ingredients).toMatchObject({ exact: 1, missing: 2 });
    expect(score.overall).toBeLessThan(0.5);
  });
});

describe("files of several recipes", () => {
  it("pairs recipes by title", () => {
    const found = [recipe({ title: "Pretzels" }), recipe({ title: "Bagels" })];
    expect(matchRecipes([{ title: "Hamburger Buns" }, { title: "Pretzels" }], found)).toEqual({
      pairs: [
        { expected: 0, found: null },
        { expected: 1, found: 0 },
      ],
      extra: 1,
    });
  });

  it("pairs one read under another name by its ingredients", () => {
    const lines = (texts: string[]) => texts.map((text) => ({ id: text, text, heading: false }));
    const cookies = ["1 cup butter", "1/2 cup powdered sugar", "2 cups flour"];
    const found = [
      recipe({ title: "Cookies", ingredients: lines(cookies) }),
      recipe({ title: "Lemonade", ingredients: lines(["4 lemons", "1 cup sugar"]) }),
    ];
    expect(
      matchRecipes(
        [{ title: "Powdered Sugar Cookies", ingredients: ["## Dough", ...cookies] }],
        found,
      ),
    ).toEqual({ pairs: [{ expected: 0, found: 0 }], extra: 1 });
    // Ingredients that don't match leave it not found.
    expect(
      matchRecipes([{ title: "Shortbread", ingredients: ["3 eggs", "2 cups milk"] }], found).pairs,
    ).toEqual([{ expected: 0, found: null }]);
  });
});
