import { describe, expect, it } from "vitest";
import type { WordLink } from "../../../shared/recipe";
import {
  LineCache,
  condenseBlankLines,
  callerChange,
  headingChoices,
  keptIndex,
  lineInfo,
  lineLinks,
  nextNumber,
  noteLinkRows,
  noteWordLinkSpans,
  stepNumbers,
  timeFinished,
  withWordSpans,
  wordLinkSpans,
} from "./lineLooks";

describe("lineInfo", () => {
  it("reads blank lines, headings, times and gaps", () => {
    expect(lineInfo("   ", "ingredients").blank).toBe(true);
    expect(lineInfo("For the crust:", "ingredients").heading).toBe(true);
    expect(lineInfo("CRUST", "directions").heading).toBe(true);
    expect(lineInfo("1 cup flour", "ingredients")).toMatchObject({
      blank: false,
      heading: false,
      times: [],
      gaps: [],
    });
    const step = "Simmer for 18 minutes, then rest 5 minutes.";
    expect(lineInfo(step, "directions").times.map(([s, e]) => step.slice(s, e))).toEqual([
      "18 minutes",
      "5 minutes",
    ]);
    // Times only in Directions.
    expect(lineInfo(step, "ingredients").times).toEqual([]);
  });

  it("finds the test page's typo, and reads the owner's two examples (U28)", () => {
    const cool = "Let it cool for 1 to 11/2 hours, or chill it overnight.";
    expect(lineInfo(cool, "directions").gaps.map((g) => g.text)).toEqual(["1 to 11/2 hours"]);
    const butter = "3 Tbsp butter, divided (2 for the pan, 1 for the crust)";
    expect(lineInfo(butter, "ingredients").gaps).toEqual([]);
    expect(lineInfo("1 spoonful Dijon mustard", "ingredients").gaps).toEqual([]);
  });

  it("Notes: headings by their colon, but no times and no ? (U28 part 2)", () => {
    for (const text of ["Bake for 1 to 11/2 hours", "2 for the pan", "CRUST"]) {
      expect(lineInfo(text, "notes")).toEqual({
        blank: false,
        heading: false,
        times: [],
        gaps: [],
      });
    }
    expect(lineInfo("For the crust:", "notes")).toEqual({
      blank: false,
      heading: true,
      times: [],
      gaps: [],
    });
    expect(lineInfo("Day 2:", "notes").heading).toBe(true);
    expect(lineInfo("   ", "notes").blank).toBe(true);
  });

  it("reads a pasted bullet line as the words after it", () => {
    expect(lineInfo("• For the sauce:", "ingredients").heading).toBe(true);
  });
});

describe("LineCache", () => {
  it("works a line out once while its words stay the same", () => {
    const cache = new LineCache("ingredients", 2);
    const a = cache.get("1 cup flour");
    expect(cache.get("1 cup flour")).toBe(a);
    cache.get("2 eggs");
    cache.get("salt");
    expect(cache.get("salt").blank).toBe(false);
  });
});

describe("step numbers", () => {
  const lines = [
    { blank: false, heading: true },
    { blank: false, heading: false },
    { blank: false, heading: false },
    { blank: true, heading: false },
    { blank: true, heading: false },
    { blank: false, heading: true },
    { blank: false, heading: false },
  ];
  it("carry on after blank lines and a heading", () => {
    expect(stepNumbers(lines)).toEqual([null, 1, 2, null, null, null, 3]);
  });
  it("give an empty line the next number", () => {
    const numbers = stepNumbers(lines);
    expect(nextNumber(numbers, 3)).toBe(3);
    expect(nextNumber(numbers, 0)).toBe(1);
    expect(nextNumber(numbers, -1)).toBe(1);
  });
});

describe("timeFinished", () => {
  const text = "Bake for 18 minutes";
  const time = [9, 19] as const;
  it("waits while the cursor is in the time's last word", () => {
    expect(timeFinished(text, time, 19)).toBe(false);
    expect(timeFinished(text, time, 15)).toBe(false);
  });
  it("is finished on another line, before the time or past it", () => {
    expect(timeFinished(text, time, null)).toBe(true);
    expect(timeFinished(text, time, 9)).toBe(true);
    expect(timeFinished(`${text}, until`, time, 26)).toBe(true);
  });
});

describe("condenseBlankLines", () => {
  it("keeps one blank line where there were several", () => {
    expect(condenseBlankLines("a\n\n\n\nb\n\nc\r\n\r\n\r\nd")).toBe("a\n\nb\n\nc\n\nd");
    expect(condenseBlankLines("a\n  \n\t\nb")).toBe("a\n\nb");
  });
});

describe("headingChoices", () => {
  it("puts the Heading button's choices on their typed lines", () => {
    const text = "Crust\n\n1 cup flour\nNote: sift";
    const lines = [
      { heading: true, headingByHand: true },
      { heading: false },
      { heading: false, headingByHand: true },
    ];
    expect([...headingChoices(text, "ingredients", lines)]).toEqual([
      [0, true],
      [3, false],
    ]);
  });

  it("keeps headings the words alone wouldn't make (an import's section names)", () => {
    const text = "Crust\nMix the flour and butter.\nFilling\nStir the fruit.";
    const lines = [{ heading: true }, { heading: false }, { heading: true }, { heading: false }];
    expect([...headingChoices(text, "directions", lines)]).toEqual([
      [0, true],
      [2, true],
    ]);
    // A heading the words already make needs no choice.
    expect([...headingChoices("For the crust:\nMix.", "directions", lines.slice(0, 2))]).toEqual(
      [],
    );
  });
});

describe("callerChange", () => {
  it("replaces only what changed, and nothing when the text is the same", () => {
    expect(callerChange("1 cup flour\n2 eggs", "1 cup flour\n3 eggs")).toEqual({
      from: 12,
      to: 13,
      insert: "3",
    });
    expect(callerChange("a\nb", "a\nb")).toBeNull();
  });

  it("reads Windows line endings as the box keeps them, adding no blank line", () => {
    expect(callerChange("1 cup flour\n2 eggs", "1 cup flour\r\n2 eggs")).toBeNull();
    expect(callerChange("a\nb", "a\r\nb\r\nc")).toEqual({ from: 3, to: 3, insert: "\nc" });
  });
});

describe("lineLinks and keptIndex", () => {
  it("find the typed lines of the caller's lines, blank lines skipped", () => {
    const text = "For the top:\n\n1 batch pie crust\n1 egg";
    const lines = [{}, { linkedRecipeId: "crust" }, { linkedRecipeId: null }];
    expect(lineLinks(text, "ingredients", lines)).toEqual([{ line: 2, recipeId: "crust" }]);
    expect(keptIndex(text, "ingredients", 2)).toBe(1);
    expect(keptIndex(text, "ingredients", 1)).toBe(-1);
    expect(keptIndex(text, "ingredients", 3)).toBe(2);
  });
});

describe("noteLinkRows", () => {
  it("gives the typed lines a note's links are on, blank lines counted", () => {
    const text = "Serving:\nServe with gravy.\n\n\nServe with gravy.";
    expect(
      noteLinkRows(text, [
        { text: "Serve with gravy.", recipeId: "g" },
        { text: "Serve with gravy.", recipeId: "h", n: 1 },
      ]),
    ).toEqual([
      { line: 1, recipeId: "g" },
      { line: 4, recipeId: "h" },
    ]);
    expect(noteLinkRows("Serving:", [{ text: "Serving:", recipeId: "g" }])).toEqual([]);
    expect(noteLinkRows("Anything", null)).toEqual([]);
  });
});

describe("linked words in the box (U49)", () => {
  const A = "11111111-1111-4111-8111-111111111111";
  it("hands spans to lines and back, past bullets and blank lines", () => {
    const text = "- 1 cup salsa\n\nWarm tortillas";
    const lines: { id: string; text: string; heading: boolean; links?: WordLink[] }[] = [
      { id: "a", text: "1 cup salsa", heading: false },
      { id: "b", text: "Warm tortillas", heading: false },
    ];
    const linked = withWordSpans(lines, text, "ingredients", [
      { line: 0, from: 8, to: 13, recipeId: A },
      { line: 2, from: 5, to: 14, recipeId: A },
    ]);
    expect(linked.map((l) => l.links)).toEqual([
      [{ words: "salsa", recipeId: A }],
      [{ words: "tortillas", recipeId: A }],
    ]);
    expect(wordLinkSpans(text, "ingredients", linked)).toEqual([
      { line: 0, from: 8, to: 13, recipeId: A },
      { line: 2, from: 5, to: 14, recipeId: A },
    ]);
    // Spans gone: the links go too; a heading never keeps them.
    expect(withWordSpans(linked, text, "ingredients", [])[0]).not.toHaveProperty("links");
  });

  it("finds a note's linked words", () => {
    const text = "Make ahead:\nServe with the gravy.";
    const links = [{ text: "Serve with the gravy.", recipeId: A, words: "the gravy" }];
    expect(noteWordLinkSpans(text, links)).toEqual([{ line: 1, from: 11, to: 20, recipeId: A }]);
  });
});
