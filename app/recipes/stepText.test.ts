import { describe, expect, it } from "vitest";
import { directionsFromText, ingredientsFromText } from "../../shared/recipeLines";
import type { ShowOptions } from "../../shared/scale";
import { placedStepIngredients } from "../../shared/stepIngredients";
import { showStepText, stepTexts } from "./stepText";
import { withWordLinks } from "./linkedWords";

// U70: a step's amounts in its own words. A wrong amount is worse than none, so what has no clear
// place goes under the step.

function inText(
  ingredients: string,
  directions: string,
  options: Partial<ShowOptions> & { held?: string[] } = {},
) {
  let n = 0;
  const lines = ingredientsFromText(ingredients, [], () => `i${n++}`);
  let m = 0;
  const steps = directionsFromText(directions, [], () => `s${m++}`);
  const scaling = {
    factor: options.factor ?? 1,
    units: options.units ?? ("written" as const),
    held: new Set(options.held ?? []),
  };
  const texts = stepTexts(placedStepIngredients(lines, steps), lines, steps, scaling);
  return steps.map((step) => {
    const { added, also } = texts.get(step.id)!;
    const say = (line: { pieces: { text: string }[] }) => line.pieces.map((p) => p.text).join("");
    const words = say(showStepText(step.text, 0, step.text.length, added, scaling));
    return also.length === 0
      ? words
      : `${words} [${also.map((u) => say(u.line) + (u.unsure ? ` (${u.unsure.short})` : "")).join(" · ")}]`;
  });
}

describe("amounts in a step's text", () => {
  it("go after each ingredient's name, once in the recipe", () => {
    expect(
      inText(
        "1½ cups all-purpose flour\n2 tsp baking powder\n3 large eggs\nSalt",
        "Whisk the flour, baking powder and salt.\nBeat in the eggs, then beat the eggs and flour again.",
      ),
    ).toEqual([
      "Whisk the flour (1½ cups), baking powder (2 tsp) and salt.",
      "Beat in the eggs (3 large), then beat the eggs and flour again.",
    ]);
  });

  it("aren't added where the step gives its own, and the rest is worked out", () => {
    expect(
      inText(
        "1 cup sugar, divided\n½ cup butter",
        "Beat the butter with ¾ cup of the sugar.\nSprinkle with the remaining sugar.",
      ),
    ).toEqual([
      "Beat the butter (½ cup) with ¾ cup of the sugar.",
      "Sprinkle with the remaining sugar (¼ cup).",
    ]);
  });

  it("scale and convert as the ingredient list does, and stay for a line kept as written", () => {
    const recipe = [
      "2 cups flour\n1 (15-ounce) can black beans\n2 garlic cloves",
      "Mix the flour and beans.\nAdd the garlic.",
    ] as const;
    expect(inText(...recipe)).toEqual([
      "Mix the flour (2 cups) and beans (1 15-ounce can).",
      "Add the garlic (2 cloves).",
    ]);
    expect(inText(...recipe, { factor: 2, held: ["i2"] })).toEqual([
      "Mix the flour (4 cups) and beans (2 15-ounce cans).",
      "Add the garlic (2 cloves).",
    ]);
    expect(inText("2 cups (240 g) flour", "Sift the flour.", { units: "metric" })).toEqual([
      "Sift the flour (240 g).",
    ]);
  });

  it("go under the step when they have no clear place in it", () => {
    expect(
      inText(
        "2 tsp lemon zest\n1 tsp lime zest\n4 large eggs, plus 4 yolks\nJuice of 1 lemon",
        "Stir in both zests.\nAdd the eggs and lemon juice.",
      ),
    ).toEqual([
      "Stir in both zests. [2 tsp lemon zest · 1 tsp lime zest]",
      "Add the eggs and lemon juice. [4 large eggs, plus 4 yolks · Juice of 1 lemon]",
    ]);
  });

  it("never land on something else named after the ingredient", () => {
    const [step] = inText("1 cup strawberries", "Spread with the strawberry buttercream.");
    expect(step).not.toContain("strawberry (");
    expect(inText("2 lb chicken", "For the chicken: Brown the chicken well.")).toEqual([
      "For the chicken: Brown the chicken (2 lb) well.",
    ]);
  });

  it("leave a step's linked words linked", () => {
    const added = [{ at: 13, piece: { text: "(1 cup butter)", added: true } }];
    const text = "Melt a butter, then add the butter.";
    const line = showStepText(text, 0, text.length, added, {
      factor: 1,
      units: "written",
      held: new Set(),
    });
    const { parts } = withWordLinks(text, [{ line }], [{ words: "butter", n: 1, recipeId: "r" }]);
    const at = parts.findIndex((p) => "recipeId" in p);
    const before = parts
      .slice(0, at)
      .map((p) => ("line" in p ? p.line.pieces.map((x) => x.text).join("") : ""))
      .join("");
    expect(before).toBe("Melt a butter (1 cup butter), then add the ");
  });
});
