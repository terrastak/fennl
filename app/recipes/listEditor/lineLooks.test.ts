import { describe, expect, it } from "vitest";
import {
  LineCache,
  blankRuns,
  condenseBlankLines,
  callerChange,
  foldedRuns,
  headingChoices,
  lineInfo,
  nextNumber,
  runAt,
  stepNumbers,
  timeFinished,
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

  it("finds the test page's three parts Fennl can't read", () => {
    const butter = "3 Tbsp butter, divided (2 for the pan, 1 for the crust)";
    expect(lineInfo(butter, "ingredients").gaps.map((g) => g.text)).toEqual(["2", "1"]);
    expect(lineInfo("1 spoonful Dijon mustard", "ingredients").gaps.map((g) => g.text)).toEqual([
      "1 spoonful",
    ]);
    const cool = "Let it cool for 1 to 11/2 hours, or chill it overnight.";
    expect(lineInfo(cool, "directions").gaps.map((g) => g.text)).toEqual(["1 to 11/2 hours"]);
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
  it("carry on after a gap and a heading, and skip blank lines", () => {
    expect(stepNumbers(lines)).toEqual([null, 1, 2, null, null, null, 3]);
  });
  it("give an empty line the next number", () => {
    const numbers = stepNumbers(lines);
    expect(nextNumber(numbers, 3)).toBe(3);
    expect(nextNumber(numbers, 0)).toBe(1);
    expect(nextNumber(numbers, -1)).toBe(1);
  });
});

describe("blankRuns", () => {
  it("groups blank lines that follow each other", () => {
    expect(blankRuns([false, true, true, false, true, false, true])).toEqual([
      { first: 1, last: 2 },
      { first: 4, last: 4 },
      { first: 6, last: 6 },
    ]);
  });
});

describe("runAt", () => {
  const blank = [false, true, true, false, true];
  const at = (line: number) => runAt(line, blank.length, (i) => blank[i] ?? false);
  it("finds the whole run of blank lines around the cursor's line", () => {
    expect(at(1)).toEqual({ first: 1, last: 2 });
    expect(at(2)).toEqual({ first: 1, last: 2 });
    expect(at(4)).toEqual({ first: 4, last: 4 });
  });
  it("is nothing on a line with words, or outside the box", () => {
    expect(at(0)).toBeNull();
    expect(at(3)).toBeNull();
    expect(at(-1)).toBeNull();
    expect(at(5)).toBeNull();
  });
});

describe("foldedRuns", () => {
  const blank = [false, true, true, false, true, false, true, true, true];
  it("folds every run while the cursor is on words", () => {
    expect(foldedRuns(blank, null)).toEqual([
      { first: 1, last: 2 },
      { first: 4, last: 4 },
      { first: 6, last: 8 },
    ]);
  });
  it("leaves the run with the cursor open, whichever line of it the cursor is on", () => {
    expect(foldedRuns(blank, { first: 1, last: 2 })).toEqual([
      { first: 4, last: 4 },
      { first: 6, last: 8 },
    ]);
    expect(foldedRuns(blank, { first: 6, last: 8 })).toEqual([
      { first: 1, last: 2 },
      { first: 4, last: 4 },
    ]);
  });
  it("keeps the rest of a run folded when only part of it is open", () => {
    expect(foldedRuns(blank, { first: 7, last: 7 })).toEqual([
      { first: 1, last: 2 },
      { first: 4, last: 4 },
      { first: 6, last: 6 },
      { first: 8, last: 8 },
    ]);
    // An open part reaching past the run's lines (a line that just got words) changes nothing else.
    expect(foldedRuns(blank, { first: 3, last: 4 })).toEqual([
      { first: 1, last: 2 },
      { first: 6, last: 8 },
    ]);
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
