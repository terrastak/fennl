import { describe, expect, it } from "vitest";
import {
  carryWordLinks,
  isWordLinks,
  lineLinkIds,
  placedWordLinks,
  wordLinkRange,
  wordLinksAt,
} from "./wordLinks";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const isId = (v: unknown) => typeof v === "string" && v.length === 36;

describe("word links", () => {
  it("finds the linked words, the n-th time they appear", () => {
    const text = "Serve with salsa, more salsa and tortillas.";
    expect(wordLinkRange(text, { words: "salsa", recipeId: A })).toEqual([11, 16]);
    expect(wordLinkRange(text, { words: "salsa", recipeId: A, n: 1 })).toEqual([23, 28]);
    expect(wordLinkRange(text, { words: "salsa", recipeId: A, n: 2 })).toBeNull();
  });

  it("makes links from where they are, trimming spaces and keeping several", () => {
    const text = "Serve with salsa, more salsa and tortillas.";
    expect(
      wordLinksAt(text, [
        { from: 32, to: 43, recipeId: B },
        { from: 22, to: 29, recipeId: A },
      ]),
    ).toEqual([
      { words: "salsa", recipeId: A, n: 1 },
      { words: "tortillas.", recipeId: B },
    ]);
    expect(wordLinksAt(text, [{ from: 4, to: 4, recipeId: A }])).toBeUndefined();
  });

  it("places links left to right, leaving out ones that overlap", () => {
    const text = "warm tortillas";
    expect(
      placedWordLinks(text, [
        { words: "tortillas", recipeId: B },
        { words: "warm tortillas", recipeId: A },
      ]),
    ).toEqual([{ range: [0, 14], recipeId: A }]);
  });

  it("keeps links whose words are still there after an edit", () => {
    const links = [
      { words: "salsa", recipeId: A },
      { words: "tortillas", recipeId: B },
    ];
    expect(carryWordLinks("Serve with salsa and tortillas", links, "Serve with salsa")).toEqual([
      { words: "salsa", recipeId: A },
    ]);
    expect(carryWordLinks("salsa", links.slice(0, 1), "chips")).toBeUndefined();
  });

  it("lists a line's linked recipes once each, none for a heading", () => {
    expect(
      lineLinkIds({
        text: "salsa and salsa",
        linkedRecipeId: B,
        links: [
          { words: "salsa", recipeId: A },
          { words: "salsa", recipeId: A, n: 1 },
        ],
      }),
    ).toEqual([B, A]);
    expect(lineLinkIds({ heading: true, linkedRecipeId: A })).toEqual([]);
  });

  it("checks what's stored", () => {
    expect(isWordLinks(undefined, isId, 100)).toBe(true);
    expect(isWordLinks([{ words: "salsa", recipeId: A, n: 1 }], isId, 100)).toBe(true);
    expect(isWordLinks([{ words: " ", recipeId: A }], isId, 100)).toBe(false);
    expect(isWordLinks([{ words: "salsa", recipeId: "x" }], isId, 100)).toBe(false);
    expect(isWordLinks([{ words: "salsa", recipeId: A, n: 0 }], isId, 100)).toBe(false);
    expect(isWordLinks([{ words: "salsa", recipeId: A, extra: 1 }], isId, 100)).toBe(false);
  });
});
