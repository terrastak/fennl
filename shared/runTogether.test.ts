import { describe, expect, it } from "vitest";
import { runTogether, splitRunTogether } from "./runTogether";

// The run-together lines found in the owner's Paprika library (2026-12-18), and lines from it
// that must stay whole.

describe("run-together ingredient lines", () => {
  it("splits a lost line break between two ingredients", () => {
    expect(
      runTogether("1 teaspoon (3 grams) kosher salt 2 large egg yolks (37 grams), room temp"),
    ).toEqual({
      parts: ["1 teaspoon (3 grams) kosher salt", "2 large egg yolks (37 grams), room temp"],
      sure: true,
    });
    expect(
      runTogether("1 teaspoon (3 grams) kosher salt 1 teaspoon (4 grams) vanilla extract")?.parts,
    ).toEqual(["1 teaspoon (3 grams) kosher salt", "1 teaspoon (4 grams) vanilla extract"]);
  });

  it("splits a whole list pasted onto one line", () => {
    const found = runTogether(
      "1 stick + 6T butter, softened3/4 c. packed brown sugar1/2 c. granulated sugar2 eggs1 t. vanilla",
    );
    expect(found?.parts).toEqual([
      "1 stick + 6T butter, softened",
      "3/4 c. packed brown sugar",
      "1/2 c. granulated sugar",
      "2 eggs",
      "1 t. vanilla",
    ]);
  });

  it("leaves whole lines alone", () => {
    for (const line of [
      "6 ounces (about a generous 1 cup) fresh blueberries",
      "1/2 teaspoon ground cinnamon (use 1 teaspoon if you love cinnamon)",
      "1 stick 1/2 Cup Butter, Softened",
      "1/4 cup 1/2 stick unsalted butter",
      "10 tablespoons 1 1/4 sticks unsalted butter, room temperature",
      "1 whole pork tenderloin, approximately 1 pound",
      "3 pieces bacon, diced, cooked, reserving 1 tablespoon bacon fat",
      "2 ounces sugar, approximately 1/4 cup",
      "1 cup sugar 200g",
      "1 1/2 teaspoons baking powder 5g",
      "1 lb. (minus 1/2 cup) powdered sugar",
      "1 egg plus 1 large egg yolk",
      "Juice of 2 large lemons",
      "2 cups flour",
      "Salt and pepper",
    ]) {
      expect(runTogether(line), line).toBeNull();
    }
  });

  it("splits only the clear ones in an import's text, changing no words", () => {
    const text = "2 cups flour\n1 teaspoon kosher salt 2 large egg yolks\n1 cup sugar 200g";
    expect(splitRunTogether(text)).toEqual({
      text: "2 cups flour\n1 teaspoon kosher salt\n2 large egg yolks\n1 cup sugar 200g",
      split: 1,
    });
  });
});

describe("splitting a draft's and a recipe's lines", () => {
  it("splits a draft's clear lines, keeping the first part's id and the line's confidence", async () => {
    const { splitDraftLines } = await import("./runTogether");
    let n = 0;
    const draft = splitDraftLines(
      {
        version: 1,
        source: "paprika",
        externalId: null,
        externalHash: null,
        inputs: [],
        fields: {
          ingredients: {
            value: [
              { id: "a", text: "2 cups flour", heading: false },
              { id: "b", text: "1 teaspoon kosher salt 2 large egg yolks", heading: false },
            ],
            confidence: "high",
            from: [],
          },
        },
        lineConfidence: { ingredients: ["high", "low"], directions: null },
        categories: null,
        photos: [],
        warnings: [],
        producer: { importer: "test", model: null },
      } as unknown as Parameters<typeof splitDraftLines>[0],
      () => `new-${++n}`,
    );
    expect(draft.fields.ingredients?.value.map((l) => [l.id, l.text])).toEqual([
      ["a", "2 cups flour"],
      ["b", "1 teaspoon kosher salt"],
      ["new-1", "2 large egg yolks"],
    ]);
    expect(draft.lineConfidence.ingredients).toEqual(["high", "low", "low"]);
    expect(draft.splitLines).toBe(1);
  });

  it("splits one line of a recipe on request, and nothing that isn't run together", async () => {
    const { splitLineIn } = await import("./runTogether");
    const lines = [
      { id: "a", text: "1 teaspoon kosher salt 2 large egg yolks", heading: false },
      { id: "b", text: "2 cups flour", heading: false },
    ];
    expect(splitLineIn(lines, "a", () => "c")?.map((l) => [l.id, l.text])).toEqual([
      ["a", "1 teaspoon kosher salt"],
      ["c", "2 large egg yolks"],
      ["b", "2 cups flour"],
    ]);
    expect(splitLineIn(lines, "b")).toBeNull();
  });
});
