import { describe, expect, it } from "vitest";
import { readingGaps, type GapKind, type ReadingGap } from "../../../shared/readingGaps";
import { fixLabel, gapNotes, noteText, withFix } from "./gapNotes";

const note = (text: string, kind: GapKind) => gapNotes(text, readingGaps(text, kind), kind);
const fixed = (text: string, kind: GapKind) =>
  note(text, kind).flatMap((n) => n.fixes.map((f) => withFix(text, f)));
/** A gap over `part` of `text`, as the reader would mark it. */
const gap = (text: string, part: string, reason: ReadingGap["reason"]): ReadingGap => {
  const start = text.indexOf(part);
  return { start, end: start + part.length, text: part, reason };
};

const trimDot = (g: ReadingGap): ReadingGap =>
  g.text.endsWith(".") ? { ...g, end: g.end - 1, text: g.text.slice(0, -1) } : g;

describe("gapNotes", () => {
  it("offers the most likely change for 1½ typed without its space", () => {
    const text = "Let it cool for 1 to 11/2 hours, or chill it overnight.";
    const [n, ...more] = note(text, "step");
    expect(more).toEqual([]);
    expect(n?.title).toBe("Fennl can't read this time.");
    expect(n?.body).toBe("So there's no timer for it.");
    expect(n?.fixes).toHaveLength(1);
    expect(fixLabel(n!.fixes[0]!)).toBe("Change to “1 to 1½ hours”");
    expect(withFix(text, n!.fixes[0]!)).toBe(
      "Let it cool for 1 to 1½ hours, or chill it overnight.",
    );
    expect(fixed("Simmer 2 to 21/2 hours", "step")).toEqual(["Simmer 2 to 2½ hours"]);
    expect(fixed("Simmer for 11/2 hours", "step")).toEqual(["Simmer for 1½ hours"]);
  });

  it("puts a digit for a letter typed in its place", () => {
    for (const [text, want] of [
      ["Simmer for 1o minutes.", "Simmer for 10 minutes."],
      ["Bake for 2O minutes, until golden.", "Bake for 20 minutes, until golden."],
      ["Bake 25 to 3O minutes.", "Bake 25 to 30 minutes."],
      ["Simmer for l5 minutes.", "Simmer for 15 minutes."],
      ["Steam for 1O-12 minutes.", "Steam for 10-12 minutes."],
    ] as const) {
      expect(fixed(text, "step"), text).toEqual([want]);
    }
  });

  it("puts right a unit spelt one letter off, a slash typed early and a range written backwards", () => {
    expect(fixed("2 tablesoons maple syrup", "ingredient")).toEqual(["2 tablespoons maple syrup"]);
    expect(fixed("1½ teasoons ground cumin", "ingredient")).toEqual(["1½ teaspoons ground cumin"]);
    expect(fixed("Add 2 Tablepsoons of honey.", "step")).toEqual(["Add 2 Tablespoons of honey."]);
    expect(fixed("Simmer 2 to 2/12 hours", "step")).toEqual(["Simmer 2 to 2½ hours"]);
    expect(fixed("1 1/8 to 1/4 cups warm water", "ingredient")).toEqual([
      "1 1/8 to 1 1/4 cups warm water",
    ]);
    expect(fixed("Bake for 24?-28 minutes, until golden.", "step")).toEqual([
      "Bake for 24-28 minutes, until golden.",
    ]);
  });

  // The reader may learn some of these wordings (U28 part 1 goes on): the notes are tested on
  // the gaps it marks today, given here.
  it("offers minutes for a bare number or range only when it can only mean minutes", () => {
    const one = "Bake at 350 for 30.";
    const [n] = gapNotes(one, [gap(one, "30.", "time-unread")].map(trimDot), "step");
    expect(n?.title).toBe("Fennl can't tell what “30” measures.");
    expect(n?.fixes.map((f) => withFix(one, f))).toEqual(["Bake at 350 for 30 minutes."]);
    const range = "Bake at 350 for 30 to 35, until browned.";
    expect(
      gapNotes(range, [gap(range, "30 to 35", "time-unread")], "step")[0]?.fixes.map((f) =>
        withFix(range, f),
      ),
    ).toEqual(["Bake at 350 for 30 to 35 minutes, until browned."]);
    // "for 2" could be minutes or hours.
    const two = "Bake at 350 for 2.";
    expect(gapNotes(two, [gap(two, "2", "time-unread")], "step")[0]?.fixes).toEqual([]);
    // Things that can take hours, or nothing that says minutes: no change offered.
    for (const text of [
      "Slow cook on low for 6 to 8.",
      "Marinate for 8 to 12.",
      "Brine the turkey for 12.",
      "Chill for 24.",
      "Refrigerate for 6.",
      "Soak the beans for 8 to 10.",
      "Roast at 325 for 5.",
      "Let the dough rise for 45.",
    ]) {
      const part = /\d+(?: to \d+)?(?=\.$)/u.exec(text)?.[0] ?? "";
      expect(gapNotes(text, [gap(text, part, "time-unread")], "step")[0]?.fixes, text).toEqual([]);
    }
  });

  it("offers both readings of a clock-style time, for the person to pick", () => {
    const n = note("Boil for 1:30", "step")[0]!;
    expect(n.title).toBe("Fennl can't read “1:30”.");
    expect(n.fixes.map(fixLabel)).toEqual([
      "Change to “1 hour 30 minutes”",
      "Change to “1 minute 30 seconds”",
    ]);
    // Something done for seconds: the minutes first.
    expect(note("Microwave on high for 1:30.", "step")[0]!.fixes.map(fixLabel)).toEqual([
      "Change to “1 minute 30 seconds”",
      "Change to “1 hour 30 minutes”",
    ]);
  });

  it("reads tiny fraction characters, a decimal comma and a cut-short measure", () => {
    for (const [text, part, reason, kind, want] of [
      ["Bake for 1¹⁄₂ hours", "¹⁄₂", "number-form", "step", "Bake for 1½ hours"],
      ["Rest for 1,5 hours", "1,5 hours", "time-misread", "step", "Rest for 1.5 hours"],
      ["2 tablesp sugar", "2 tablesp", "unit-unknown", "ingredient", "2 Tbsp sugar"],
      ["Eggs 2 large", "2 large", "no-amount", "ingredient", "2 large eggs"],
    ] as const) {
      const [n] = gapNotes(text, [gap(text, part, reason)], kind);
      expect(
        n?.fixes.map((f) => withFix(text, f)),
        text,
      ).toEqual([want]);
    }
  });

  it("only says what Fennl couldn't read when no change is sure", () => {
    // Parts that come to more than the whole: a mistake Fennl can't put right for the person.
    expect(
      noteText(
        note("6 tablespoons butter, divided (4 for the sauce, 3 for the pan)", "ingredient"),
      ),
    ).toBe("Fennl can't tell what “4” and “3” measure. So they won't change when you scale.");
    for (const [text, part, reason, words] of [
      [
        "1,000,000 g sugar",
        "1,000,000 g",
        "number-form",
        "Fennl can't read “1,000,000 g”. So it won't change when you scale.",
      ],
      [
        "1 cup sugar, divided (12 for this)",
        "12",
        "amount-unread",
        "Fennl can't tell what “12” measures. So it won't change when you scale.",
      ],
      [
        "Milk 1 1/2",
        "1",
        "no-amount",
        "Fennl can't tell how much “1” is. So it won't change when you scale.",
      ],
      [
        "Flour 2 heaped",
        "2 heaped",
        "no-amount",
        "Fennl can't tell how much “2 heaped” is. So it won't change when you scale.",
      ],
    ] as const) {
      const notes = gapNotes(text, [gap(text, part, reason)], "ingredient");
      expect(
        notes.flatMap((n) => n.fixes),
        text,
      ).toEqual([]);
      expect(noteText(notes)).toBe(words);
    }
  });

  it("never tells the person what to type", () => {
    for (const text of ["Let it cool for 1 to 11/2 hours.", "Boil for 1:30"]) {
      expect(noteText(note(text, "step"))).not.toMatch(/written|write|type/iu);
    }
    expect(noteText(note("2 tablesp sugar", "ingredient"))).not.toMatch(/written|write|type/iu);
  });

  it("says what it suggests to screen readers", () => {
    expect(noteText(note("Let it cool for 1 to 11/2 hours.", "step"))).toBe(
      "Fennl can't read this time. So there's no timer for it. Fennl suggests “1 to 1½ hours”.",
    );
  });

  it("only ever offers a change Fennl reads, leaving nothing new unread", () => {
    const lines: [string, GapKind][] = [
      ["Let it cool for 1 to 11/2 hours, or chill it overnight.", "step"],
      ["Simmer 2 to 21/2 hours", "step"],
      ["Boil for 1:30", "step"],
      ["Bake at 350 for 30.", "step"],
      ["Bake at 350 for 30 to 35, until browned.", "step"],
      ["Bake for 1¹⁄₂ hours", "step"],
      ["Rest for 1,5 hours", "step"],
      ["Eggs 2 large", "ingredient"],
      ["2 tablesp sugar", "ingredient"],
      ["Onions 2", "ingredient"],
      ["3 Tbsp butter, divided (2 for the pan, 1 for the crust)", "ingredient"],
      ["11/2 cups milk", "ingredient"],
      ["Simmer for 1o minutes.", "step"],
      ["2 tablesoons maple syrup", "ingredient"],
      ["1 1/8 to 1/4 cups warm water", "ingredient"],
      ["Bake for 24?-28 minutes, until golden.", "step"],
      ["Simmer 2 to 2/12 hours", "step"],
    ];
    for (const [text, kind] of lines) {
      for (const n of note(text, kind)) {
        for (const f of n.fixes) {
          expect(readingGaps(withFix(text, f), kind), `${text} → ${f.insert}`).toEqual([]);
        }
      }
    }
    // Two typos on one line: each change reads its own part and leaves the other as it was.
    const two = "Simmer for 1 to 11/2 hours, then boil for 1:30.";
    const notes = note(two, "step");
    expect(notes).toHaveLength(2);
    const first = withFix(two, notes[0]!.fixes[0]!);
    expect(first).toBe("Simmer for 1 to 1½ hours, then boil for 1:30.");
    expect(readingGaps(first, "step").map((g) => g.text)).toEqual(["1:30"]);
  });
});
