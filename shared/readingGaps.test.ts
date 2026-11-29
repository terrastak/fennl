import { describe, expect, it } from "vitest";
import { gapShape, misspeltUnit, readingGaps } from "./readingGaps";

// U28: the parts of a line Fennl couldn't read, for the editor's "?" and dashed underline and for
// the record of what Fennl struggles with. The whole catalogue is in readingCatalogue.test.ts.

const gaps = (text: string, kind: "ingredient" | "step" = "ingredient") =>
  readingGaps(text, kind).map((g) => [g.text, g.reason]);

describe("the parts of a line Fennl couldn't read", () => {
  it("marks nothing in a line it reads, or in plain words", () => {
    expect(gaps("1 1/2 cups (190 g) flour, sifted")).toEqual([]);
    expect(gaps("Salt and pepper to taste")).toEqual([]);
    expect(gaps("a few sprigs fresh thyme")).toEqual([]);
    expect(gaps("1 heaping tablespoon cocoa")).toEqual([]);
    expect(gaps("Juice of 1 lemon")).toEqual([]);
    expect(gaps("7-Up, for the glaze")).toEqual([]);
    expect(gaps("Butter for a 9x13-inch pan")).toEqual([]);
    expect(gaps("Simmer for half an hour.", "step")).toEqual([]);
    expect(gaps("Preheat the oven to 180C/160C fan/gas 4.", "step")).toEqual([]);
    expect(gaps("Line a 12-cup muffin tin.", "step")).toEqual([]);
    expect(gaps("Line a second pan with liners.", "step")).toEqual([]);
    expect(gaps("Refrigerate for up to 72 hours.", "step")).toEqual([]);
  });

  it("marks a measure Fennl has no unit for", () => {
    expect(gaps("2 tablesp sugar")).toEqual([["2 tablesp", "unit-unknown"]]);
  });

  it("marks nothing in a measure a baker knows (U28 part 2)", () => {
    expect(gaps("2 ladles stock")).toEqual([]);
    expect(gaps("Add 2 ladles of stock.", "step")).toEqual([]);
    expect(gaps("1 glass of wine")).toEqual([]);
    expect(gaps("1 spoonful Dijon mustard")).toEqual([]);
    expect(gaps("Layer with about 1 spoonful of the filling.", "step")).toEqual([]);
    expect(gaps("2 heaped spoonfuls sugar")).toEqual([]);
    expect(gaps("5 shakes of bitters")).toEqual([]);
    expect(gaps("1 mugful of water")).toEqual([]);
  });

  it("marks a unit spelt one letter off, and knows which unit it is", () => {
    expect(gaps("2 tablesoons maple syrup")).toEqual([["2 tablesoons", "amount-unread"]]);
    expect(gaps("1½ teasoons ground cumin")).toEqual([["1½ teasoons", "amount-unread"]]);
    expect(gaps("Add 2 Tablepsoons of honey.", "step")).toEqual([
      ["2 Tablepsoons", "amount-unread"],
    ]);
    expect(misspeltUnit("tablesoons")).toBe("tablespoons");
    expect(misspeltUnit("teasoon")).toBe("teaspoon");
    expect(misspeltUnit("Tablepsoons")).toBe("Tablespoons");
    expect(misspeltUnit("tablespoons")).toBeNull();
    expect(misspeltUnit("rounds")).toBeNull();
    expect(misspeltUnit("tablets")).toBeNull();
  });

  it("marks a range written backwards, and nothing in a count in a list", () => {
    expect(gaps("1 1/8 to 1/4 cups lukewarm water")).toEqual([
      ["1 1/8 to 1/4 cups", "amount-unread"],
    ]);
    expect(gaps("candy thermometer, 2 heat-safe cooling racks, 2 rimmed baking sheets")).toEqual(
      [],
    );
    expect(gaps("Flour, 2 heaped")).toEqual([["2 heaped", "no-amount"]]);
    // Food after the comma keeps its "?": a baker can't tell how much "2 beaten" is either.
    expect(gaps("Eggs, 2 beaten")).toEqual([["2 beaten", "no-amount"]]);
    expect(gaps("Onion, 1 chopped")).toEqual([["1 chopped", "no-amount"]]);
  });

  it("marks nothing in a number of packages of a size, written with a dash", () => {
    expect(gaps("2 - 1 lb packages spaghetti")).toEqual([]);
    expect(gaps("6 to 4 oz portions of fish")).toEqual([]);
  });

  it("marks a fraction typed without its space, and a letter typed for a digit", () => {
    expect(gaps("11/2 cups milk")).toEqual([["11/2 cups", "amount-unread"]]);
    expect(gaps("Whisk in 13/4 cups milk.", "step")).toEqual([["13/4 cups", "amount-unread"]]);
    expect(gaps("3/2 cups milk")).toEqual([]);
    expect(gaps("Simmer for 1o minutes.", "step")).toEqual([["1o minutes", "time-unread"]]);
    expect(gaps("Bake 25 to 3O minutes.", "step")).toEqual([["25 to 3O minutes", "time-unread"]]);
    expect(gaps("Simmer for l5 minutes.", "step")).toEqual([["l5 minutes", "time-unread"]]);
    expect(gaps("Steam for 1O-12 minutes.", "step")).toEqual([["1O-12 minutes", "time-unread"]]);
    expect(gaps("1 1l bottle water")).toEqual([]);
  });

  it("agrees with the reader on the word in, and on mugs and glasses", () => {
    expect(gaps("3 cups stock (2 in total for the soup, 1 for the sauce)")).toEqual([]);
    expect(gaps("1 large mug")).toEqual([]);
    expect(gaps("Serve in 2 large mugs.", "step")).toEqual([]);
    expect(gaps("2 tablespoonsful flour")).toEqual([]);
  });

  it("marks a number written in a way Fennl can't read", () => {
    expect(gaps("Boil hard for 1:30.", "step")).toEqual([["1:30", "number-form"]]);
    expect(gaps("1,000,000 g sugar")).toEqual([["1,000,000 g", "number-form"]]);
  });

  it("marks a number in an ingredient line with no amount Fennl found", () => {
    expect(gaps("Eggs 2 large")).toEqual([["2 large", "no-amount"]]);
  });

  it("reads the parts of a divided amount written as bare numbers (U28 part 2)", () => {
    expect(gaps("6 tablespoons butter, divided (4 for the sauce, 2 for the pan)")).toEqual([]);
    expect(gaps("3 Tbsp butter, divided (2 for the pan, 1 for the crust)")).toEqual([]);
    expect(gaps("2 cups chicken stock, divided (1 1/2 in the sauce, 1/2 to finish)")).toEqual([]);
  });

  it("marks the parts of a divided amount that come to more than the whole", () => {
    expect(gaps("6 tablespoons butter, divided (4 for the sauce, 3 for the pan)")).toEqual([
      ["4", "amount-unread"],
      ["3", "amount-unread"],
    ]);
  });

  it("marks a time in a step written with a slip", () => {
    expect(gaps("Bake for 2 to 2/12 hours.", "step")).toEqual([["2 to 2/12 hours", "time-unread"]]);
  });

  it("keeps a gap's shape without the recipe's own numbers, for the record", () => {
    const [gap] = readingGaps("Boil hard for 1:30.", "step");
    expect(gap && gapShape(gap)).toBe("n:nn");
    expect(gapShape({ text: "2  Ladles" })).toBe("n ladles");
  });
});

describe("what the review of U28 found (2026-11-29)", () => {
  it("marks a step's time with no unit", () => {
    expect(gaps("Bake at 350 for 30.", "step")).toEqual([["30", "time-unread"]]);
    expect(gaps("Bake at 350 for 30 to 35, until browned.", "step")).toEqual([
      ["30 to 35", "time-unread"],
    ]);
    expect(gaps("Refrigerate for 1 or 2 days.", "step")).toEqual([]);
    expect(
      gaps("Boil 10 minutes for up to 1,000 feet, 15 minutes for 1,001 to 3,000 feet.", "step"),
    ).toEqual([]);
  });

  it("marks nothing in a label, a name or the dairy", () => {
    expect(gaps("Yield: 24")).toEqual([]);
    expect(gaps("Serves: 4")).toEqual([]);
    expect(gaps("Oven: 350")).toEqual([]);
    expect(gaps("WD-40")).toEqual([]);
    expect(gaps("1 pint half & half")).toEqual([]);
    expect(gaps("Part 1: 3 eggs")).toEqual([]);
  });

  it("marks nothing in an amount taken away, once both parts are read", () => {
    expect(gaps("1 cup less 1 tbsp milk")).toEqual([]);
    expect(gaps("1 cup minus 1 tablespoon water")).toEqual([]);
  });

  it("stays quick, and places the part as written, when a line has long runs of spaces", () => {
    const line = `2${" ".repeat(5000)}tablesp stock`;
    const started = performance.now();
    const found = readingGaps(line, "ingredient");
    expect(performance.now() - started).toBeLessThan(200);
    expect(found.map((g) => [g.start, g.end, g.reason])).toEqual([
      [0, line.indexOf("tablesp") + "tablesp".length, "unit-unknown"],
    ]);
    const chain = `${"1 cup plus ".repeat(200)}1 cup flour`;
    const again = performance.now();
    readingGaps(chain, "ingredient");
    expect(performance.now() - again).toBeLessThan(200);
  });
});
