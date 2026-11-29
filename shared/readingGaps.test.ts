import { describe, expect, it } from "vitest";
import { gapShape, readingGaps } from "./readingGaps";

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
    expect(gaps("2 ladles stock")).toEqual([["2 ladles", "unit-unknown"]]);
    expect(gaps("Add 2 ladles of stock.", "step")).toEqual([["2 ladles", "unit-unknown"]]);
    expect(gaps("1 glass of wine")).toEqual([["1 glass", "unit-unknown"]]);
  });

  it("marks a number written in a way Fennl can't read", () => {
    expect(gaps("Boil hard for 1:30.", "step")).toEqual([["1:30", "number-form"]]);
    expect(gaps("1,000,000 g sugar")).toEqual([["1,000,000 g", "number-form"]]);
  });

  it("marks a number in an ingredient line with no amount Fennl found", () => {
    expect(gaps("Eggs 2 large")).toEqual([["2 large", "no-amount"]]);
  });

  it("marks the parts of a divided amount written as bare numbers", () => {
    expect(gaps("6 tablespoons butter, divided (4 for the sauce, 2 for the pan)")).toEqual([
      ["4", "amount-unread"],
      ["2", "amount-unread"],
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
    const line = `2${" ".repeat(5000)}ladles stock`;
    const started = performance.now();
    const found = readingGaps(line, "ingredient");
    expect(performance.now() - started).toBeLessThan(200);
    expect(found.map((g) => [g.start, g.end, g.reason])).toEqual([
      [0, line.indexOf("ladles") + "ladles".length, "unit-unknown"],
    ]);
    const chain = `${"1 cup plus ".repeat(200)}1 cup flour`;
    const again = performance.now();
    readingGaps(chain, "ingredient");
    expect(performance.now() - again).toBeLessThan(200);
  });
});
