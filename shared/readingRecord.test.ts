import { describe, expect, it } from "vitest";
import { readingGaps } from "./readingGaps";
import {
  gapPattern,
  gapRecords,
  gapWording,
  isReadingGapReport,
  WORDING_MAX,
} from "./readingRecord";

// U28 choice 7: what the record of what Fennl can't read keeps of a line.

const wordingOf = (line: string, kind: "ingredient" | "step" = "step") => {
  const [gap] = readingGaps(line, kind);
  if (!gap) throw new Error(`no gap in ${line}`);
  return gapWording(line, gap);
};

describe("the wording kept", () => {
  it("keeps the part underlined with up to three words either side", () => {
    const line = "Bring the pot to a boil and cook for 1:30 then drain well and serve hot.";
    expect(wordingOf(line)).toBe("and cook for 1:30 then drain well");
  });

  it("keeps fewer words where the line starts or ends", () => {
    expect(wordingOf("Boil hard for 1:30.")).toBe("Boil hard for 1:30.");
  });

  it("stays within 60 characters, dropping the farthest words first", () => {
    const line =
      "Stir constantly with extraordinarily patient determination for 1:30 using wooden implements";
    const wording = wordingOf(line);
    expect(wording.length).toBeLessThanOrEqual(WORDING_MAX);
    expect(wording).toContain("for 1:30");
  });

  it("widens the part to whole words and makes runs of spaces one", () => {
    expect(gapWording("Add  (8 Tbsp;113g)  butter", { start: 6, end: 12 })).toBe(
      "Add (8 Tbsp;113g) butter",
    );
  });

  it("cuts a part longer than 60 characters", () => {
    const line = "x".repeat(80);
    expect(gapWording(line, { start: 0, end: 80 })).toBe("x".repeat(60));
  });

  it("never cuts through an emoji", () => {
    const line = `${"x".repeat(59)}🍋${"y".repeat(20)}`;
    const wording = gapWording(line, { start: 0, end: line.length });
    expect(wording).toBe("x".repeat(59));
    // No half of a pair of UTF-16 units left at the end.
    expect(/[\uD800-\uDBFF]$/u.test(wording)).toBe(false);
  });

  it("keeps a part at the very start of a line", () => {
    expect(gapWording("1:30 boil then drain well and serve", { start: 0, end: 4 })).toBe(
      "1:30 boil then drain",
    );
  });

  it("keeps each part of a line with two on its own", () => {
    const line = "Cook for 1:30 then rest and cook again for 0:20 more.";
    const wordings = gapRecords([{ text: line }], "directions").map((r) => r.wording);
    expect(wordings).toEqual(["Cook for 1:30 then rest and", "cook again for 0:20 more."]);
  });
});

describe("the pattern", () => {
  it("writes every number as N, in small letters", () => {
    expect(gapPattern("Boil hard for 1:30.")).toBe("boil hard for N:N.");
    expect(gapPattern("2  Ladles of stock")).toBe("N ladles of stock");
    expect(gapPattern("Bake 2 to 2 1/2 hours")).toBe("bake N to N hours");
    expect(gapPattern("1½ cups, ¾ cup, 1¹⁄₂ tbsp, 1,000 g, 0.5 l")).toBe(
      "N cups, N cup, N tbsp, N g, N l",
    );
  });

  it("groups the same way of writing whatever its numbers", () => {
    expect(gapPattern("cook for 1:30 then")).toBe(gapPattern("cook for 2:45 then"));
  });
});

describe("the records of a list", () => {
  it("skips headings and blank lines, and keeps each wording once", () => {
    const records = gapRecords(
      [
        { text: "For the 2:30 sauce:", heading: true },
        { text: "" },
        { text: "Boil hard for 1:30." },
        { text: "Boil hard for 1:30." },
      ],
      "directions",
    );
    expect(records).toEqual([
      { wording: "Boil hard for 1:30.", reason: "number-form", list: "directions" },
    ]);
  });

  it("finds nothing in lines Fennl reads", () => {
    expect(gapRecords([{ text: "1 1/2 cups (190 g) flour, sifted" }], "ingredients")).toEqual([]);
  });
});

describe("a report the server accepts", () => {
  const gap = { wording: "Boil hard for 1:30.", reason: "number-form", list: "directions" };
  it("takes 1 to 50 well-formed wordings", () => {
    expect(isReadingGapReport({ release: "abc1234", gaps: [gap] })).toBe(true);
    expect(isReadingGapReport({ release: "abc1234", gaps: [] })).toBe(false);
    expect(isReadingGapReport({ release: "abc1234", gaps: Array(51).fill(gap) })).toBe(false);
  });

  it("refuses an unknown reason or list, a long wording or a strange release", () => {
    expect(isReadingGapReport({ release: "dev", gaps: [{ ...gap, reason: "other" }] })).toBe(false);
    expect(isReadingGapReport({ release: "dev", gaps: [{ ...gap, list: "notes" }] })).toBe(false);
    expect(
      isReadingGapReport({ release: "dev", gaps: [{ ...gap, wording: "x".repeat(61) }] }),
    ).toBe(false);
    expect(isReadingGapReport({ release: "dev", gaps: [{ ...gap, wording: "  " }] })).toBe(false);
    expect(isReadingGapReport({ release: "a b", gaps: [gap] })).toBe(false);
  });
});
