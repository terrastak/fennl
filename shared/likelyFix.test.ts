import { describe, expect, it } from "vitest";
import { likelyFix, parseFixes } from "./aiAnswer";
import { replaceInLine } from "../app/recipes/editing";

// A slip's likely fix, offered as one tap, and never a guess (owner's choices 2026-12-12).

describe("parseFixes", () => {
  it("reads what's written and what it probably is", () => {
    expect(parseFixes(["35° → 350°", "2 cups salt -> 2 tsp salt"])).toEqual([
      { from: "35°", to: "350°" },
      { from: "2 cups salt", to: "2 tsp salt" },
    ]);
  });

  it("skips anything else", () => {
    expect(parseFixes(["350°", "35° → 35°", " → 350°", "a → b → c"])).toEqual([]);
    expect(parseFixes(undefined)).toEqual([]);
  });
});

describe("likelyFix", () => {
  const fixes = parseFixes(["35° → 350°"]);

  it("offers a fix on the line that has it", () => {
    expect(likelyFix("Bake at 35° for 10 to 12 minutes.", "medium", fixes)).toEqual({
      from: "35°",
      to: "350°",
    });
    expect(likelyFix("Cream the butter.", "medium", fixes)).toBeNull();
  });

  it("never guesses on a line read with low confidence", () => {
    expect(likelyFix("Bake at 35° for 10 to 12 minutes.", "low", fixes)).toBeNull();
  });
});

describe("replaceInLine", () => {
  it("changes the words in that line only, blank lines not counted", () => {
    const text = "Cream it.\n\nBake at 35° for 12 minutes.\nCool at 35° outside.";
    expect(replaceInLine(text, 1, "directions", "35°", "350°")).toBe(
      "Cream it.\n\nBake at 350° for 12 minutes.\nCool at 35° outside.",
    );
    expect(replaceInLine(text, 0, "directions", "35°", "350°")).toBeNull();
  });
});
