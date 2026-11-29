import { describe, expect, it } from "vitest";
import { readingGaps, type GapKind } from "../../../shared/readingGaps";
import { gapNotes, noteText } from "./gapNotes";

const note = (text: string, kind: GapKind) => gapNotes(text, readingGaps(text, kind), kind);

describe("gapNotes", () => {
  it("words the test page's three examples as the mockups do", () => {
    expect(note("3 Tbsp butter, divided (2 for the pan, 1 for the crust)", "ingredient")).toEqual([
      {
        title: "Fennl can't tell what “2” and “1” measure.",
        body: "So they won't change when you scale. Written as “2 Tbsp for the pan, 1 Tbsp for the crust”, Fennl can read them.",
      },
    ]);
    expect(note("1 spoonful Dijon mustard", "ingredient")).toEqual([
      {
        title: "Fennl doesn't know how much a spoonful is.",
        body: "So it won't change when you scale or convert. Written as “1 tsp” or “1 Tbsp”, Fennl can read it.",
      },
    ]);
    expect(note("Let it cool for 1 to 11/2 hours, or chill it overnight.", "step")).toEqual([
      {
        title: "Fennl can't read this time.",
        body: "So there's no timer for it. If “11/2” means 1½, written as “1 to 1½ hours”, Fennl can read it.",
      },
    ]);
  });

  it("says how to write other gaps where there's a way", () => {
    expect(noteText(note("Boil for 1:30", "step"))).toBe(
      "Fennl can't read “1:30”. So there's no timer for it. Written as “1 hour 30 minutes” or “1 minute 30 seconds”, Fennl can read it.",
    );
    expect(noteText(note("Bake at 350 for 30.", "step"))).toBe(
      "Fennl can't tell what “30” measures. So there's no timer for it. If it means minutes, written as “30 minutes”, Fennl can read it.",
    );
    expect(noteText(note("Eggs 2 large", "ingredient"))).toBe(
      "Fennl can't tell how much “2 large” is. So it won't change when you scale. Written with the amount first, as “2 large eggs”, Fennl can read it.",
    );
    expect(noteText(note("2 ladles stock", "ingredient"))).toBe(
      "Fennl doesn't know how much a ladle is. So it won't change when you scale or convert. Written in a measure such as cups or ml, Fennl can read it.",
    );
  });

  it("names one measure, never a plural", () => {
    for (const text of ["2 mugs of flour", "2 glasses of wine", "3 ladles stock"]) {
      expect(note(text, "ingredient")[0]?.title, text).toMatch(
        /how much a (mug|glass|ladle) is\.$/u,
      );
    }
    expect(note("Add 2 mugs of stock.", "step")[0]?.title).toBe(
      "Fennl doesn't know how much a mug is.",
    );
  });

  it("offers minutes for a range of bare numbers too", () => {
    expect(noteText(note("Bake at 350 for 30 to 35, until browned.", "step"))).toBe(
      "Fennl can't tell what “30 to 35” measures. So there's no timer for it. If it means minutes, written as “30 to 35 minutes”, Fennl can read it.",
    );
  });

  it("never suggests putting the amount first when that reads another amount", () => {
    expect(noteText(note("Milk 1 1/2", "ingredient"))).toBe(
      "Fennl can't tell how much “1” is. So it won't change when you scale.",
    );
    expect(noteText(note("Flour 2 heaped", "ingredient"))).toBe(
      "Fennl can't tell how much “2 heaped” is. So it won't change when you scale.",
    );
  });

  it("offers no wording when there isn't a sure one", () => {
    expect(noteText(note("1,000,000 g sugar", "ingredient"))).toBe(
      "Fennl can't read “1,000,000 g”. So it won't change when you scale.",
    );
    expect(noteText(note("Simmer 2 to 2/12 hours", "step"))).toBe(
      "Fennl can't read this time. So there's no timer for it.",
    );
  });

  it("only ever suggests a wording Fennl reads fully", () => {
    const lines: [string, GapKind][] = [
      ["3 Tbsp butter, divided (2 for the pan, 1 for the crust)", "ingredient"],
      ["1 spoonful Dijon mustard", "ingredient"],
      ["Stir in 1 spoonful of jam", "step"],
      ["Let it cool for 1 to 11/2 hours, or chill it overnight.", "step"],
      ["Simmer 2 to 21/2 hours", "step"],
      ["Boil for 1:30", "step"],
      ["Bake at 350 for 30.", "step"],
      ["Eggs 2 large", "ingredient"],
      ["1 tablesp sugar", "ingredient"],
      ["Bake at 350 for 30 to 35, until browned.", "step"],
      ["Onions 2", "ingredient"],
    ];
    for (const [text, kind] of lines) {
      const gaps = readingGaps(text, kind);
      expect(gaps.length, text).toBeGreaterThan(0);
      for (const n of gapNotes(text, gaps, kind)) {
        for (const [, shown] of n.body.matchAll(/Written[^“]*“([^”]+)”/gu)) {
          // The suggested part put back in the line.
          const g = gaps[0]!;
          const end = gaps.at(-1)!.end;
          const tail = text.slice(end).replace(/^[^,;)]*/u, "");
          const line =
            kind === "ingredient" && g.reason === "no-amount"
              ? shown!
              : text.slice(0, g.start) +
                shown +
                (g.reason === "amount-unread" ? tail : text.slice(end));
          expect(readingGaps(line, kind), `${text} → ${line}`).toEqual([]);
        }
      }
    }
  });
});
