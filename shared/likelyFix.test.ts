import { describe, expect, it } from "vitest";
import { likelyFix, type AiLine } from "./aiAnswer";
import { replaceInLine } from "../app/recipes/editing";

// A slip's likely fix, offered as one tap, and never a guess (owner's choices 2026-12-12).

const line = (over: Partial<AiLine>): AiLine => ({
  text: "Bake at 35° for 10 to 12 minutes.",
  heading: false,
  confidence: "medium",
  unsure: ["35°"],
  likely: { from: "35°", to: "350°" },
  ...over,
});

describe("likelyFix", () => {
  it("offers a fairly sure fix of what's in the line", () => {
    expect(likelyFix("Bake at 35° for 10 to 12 minutes.", line({}))).toEqual({
      from: "35°",
      to: "350°",
    });
  });

  it("never guesses on a line read with low confidence, or offers what isn't there", () => {
    expect(likelyFix("Bake at 35° for 10 to 12 minutes.", line({ confidence: "low" }))).toBeNull();
    expect(likelyFix("Bake at 350° for 10 minutes.", line({}))).toBeNull();
    expect(likelyFix("x", line({ likely: { from: "35°", to: "35°" } }))).toBeNull();
    expect(likelyFix("x", line({ likely: null }))).toBeNull();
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
