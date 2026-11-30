import { describe, expect, it } from "vitest";
import {
  carryNoteLinks,
  condenseBlankLines,
  noteHeading,
  noteLinkIds,
  noteLines,
  noteLinksFrom,
  setNoteLink,
  toggleNoteHeading,
} from "./noteLines";
import { RECIPE_RULES, isNoteLinks, type NoteLink } from "./recipe";

const GRAVY = "11111111-1111-4111-8111-111111111111";
const SLAW = "22222222-2222-4222-8222-222222222222";

const linked = (text: string, links: NoteLink[] | null) =>
  noteLines(text, links).map((line) => line.linkedRecipeId);

describe("headings in notes", () => {
  it("is a short line ending in a colon, amounts or not", () => {
    expect(noteHeading("Make ahead:")).toBe(true);
    expect(noteHeading("  Day 2:  ")).toBe(true);
    expect(noteHeading("Make ahead")).toBe(false);
    expect(noteHeading("MAKE AHEAD")).toBe(false);
    expect(noteHeading(":")).toBe(false);
    expect(noteHeading(`${"x".repeat(80)}:`)).toBe(false);
  });

  it("toggles by adding or taking away the colon", () => {
    const text = "Make ahead\nKeeps 3 days.";
    const heading = toggleNoteHeading(text, 0);
    expect(heading).toBe("Make ahead:\nKeeps 3 days.");
    expect(toggleNoteHeading(heading, 0)).toBe(text);
    expect(toggleNoteHeading("Make ahead :  ", 0)).toBe("Make ahead");
    expect(toggleNoteHeading("a\n\nb", 1)).toBe("a\n\nb");
    expect(toggleNoteHeading("a", 5)).toBe("a");
    const long = "y".repeat(80);
    expect(toggleNoteHeading(long, 0)).toBe(long);
  });

  it("marks headings and blank lines", () => {
    expect(noteLines("Serving:\n\nWith rice.", null)).toEqual([
      { text: "Serving:", heading: true, blank: false, linkedRecipeId: null },
      { text: "", heading: false, blank: true, linkedRecipeId: null },
      { text: "With rice.", heading: false, blank: false, linkedRecipeId: null },
    ]);
  });
});

describe("links in notes", () => {
  it("attaches a link to the line with its words, the n-th when several have them", () => {
    const text = "Serve with:\nGravy.\nSlaw.\nGravy.";
    expect(linked(text, [{ text: "Gravy.", recipeId: GRAVY }])).toEqual([null, GRAVY, null, null]);
    expect(linked(text, [{ text: "Gravy.", recipeId: GRAVY, n: 1 }])).toEqual([
      null,
      null,
      null,
      GRAVY,
    ]);
  });

  it("finds a line edited lightly by an app that only knows the text", () => {
    const links = [{ text: "Serve with the gravy.", recipeId: GRAVY }];
    expect(linked("Serve with the gravy!\nKeeps well.", links)).toEqual([GRAVY, null]);
    expect(linked("Something else entirely.", links)).toEqual([null]);
  });

  it("never puts a link on a heading", () => {
    expect(linked("Gravy:", [{ text: "Gravy:", recipeId: GRAVY }])).toEqual([null]);
  });

  it("writes links back numbered among lines with the same words", () => {
    const lines = noteLines("Gravy.\nGravy.\nSlaw.", null);
    lines[1]!.linkedRecipeId = GRAVY;
    lines[2]!.linkedRecipeId = SLAW;
    expect(noteLinksFrom(lines)).toEqual([
      { text: "Gravy.", recipeId: GRAVY, n: 1 },
      { text: "Slaw.", recipeId: SLAW },
    ]);
    expect(noteLinksFrom(noteLines("Gravy.", null))).toBeNull();
  });

  it("links and unlinks a line, never a blank line or a heading", () => {
    const text = "Tips:\nServe with gravy.\n\nKeeps well.";
    const links = setNoteLink(text, null, 1, GRAVY);
    expect(links).toEqual([{ text: "Serve with gravy.", recipeId: GRAVY }]);
    expect(setNoteLink(text, links, 0, SLAW)).toEqual(links);
    expect(setNoteLink(text, links, 2, SLAW)).toEqual(links);
    expect(setNoteLink(text, links, 1, null)).toBeNull();
    expect(setNoteLink(text, links, 3, SLAW)).toEqual([
      { text: "Serve with gravy.", recipeId: GRAVY },
      { text: "Keeps well.", recipeId: SLAW },
    ]);
  });

  it("follows its line while the person types, letter by letter", () => {
    let text = "Serve with gravy";
    let links = setNoteLink(text, null, 0, GRAVY);
    for (const next of [
      "Serve with gravy.",
      "Serve with gravy. ",
      "Serve with gravy. H",
      "Serve with gravy. Hot",
    ]) {
      links = carryNoteLinks(text, links, next);
      text = next;
    }
    expect(links).toEqual([{ text: "Serve with gravy. Hot", recipeId: GRAVY }]);
  });

  it("follows lines that moved, and goes with a line deleted or made a heading", () => {
    const text = "Serve with gravy.\nKeeps 3 days.";
    const links = setNoteLink(text, null, 0, GRAVY);
    expect(carryNoteLinks(text, links, "Keeps 3 days.\n\nServe with gravy.")).toEqual(links);
    expect(carryNoteLinks(text, links, "Keeps 3 days.")).toBeNull();
    expect(carryNoteLinks(text, links, "Serve with gravy:\nKeeps 3 days.")).toBeNull();
    expect(carryNoteLinks(text, null, "Anything")).toBeNull();
  });

  it("names the recipes a note links to, each once, leaving out links matching no line", () => {
    const links = [
      { text: "Gravy.", recipeId: GRAVY },
      { text: "Gravy.", recipeId: GRAVY, n: 1 },
      { text: "Nothing like this at all", recipeId: SLAW },
    ];
    expect(noteLinkIds("Gravy.\nGravy.", links)).toEqual([GRAVY]);
    expect(noteLinkIds("Gravy.", null)).toEqual([]);
  });
});

describe("saving a note", () => {
  it("keeps one blank line of several, and none at the start or end", () => {
    expect(condenseBlankLines("\n\nOne.\n\n\n  \nTwo.\nThree.\n\n")).toBe("One.\n\nTwo.\nThree.");
    expect(condenseBlankLines("  \n")).toBe("");
  });
});

describe("the shape of a note's links", () => {
  it("accepts none, or links to recipes by their line's words", () => {
    expect(isNoteLinks(null)).toBe(true);
    expect(isNoteLinks(undefined)).toBe(true);
    expect(isNoteLinks([])).toBe(true);
    expect(isNoteLinks([{ text: "Gravy.", recipeId: GRAVY, n: 2 }])).toBe(true);
    // A note's line can be longer than a list's.
    expect(isNoteLinks([{ text: "x".repeat(3000), recipeId: GRAVY }])).toBe(true);
  });

  it("refuses anything else", () => {
    expect(isNoteLinks("Gravy")).toBe(false);
    expect(isNoteLinks([{ text: "", recipeId: GRAVY }])).toBe(false);
    expect(isNoteLinks([{ text: "Gravy.", recipeId: "not-an-id" }])).toBe(false);
    expect(isNoteLinks([{ text: "Gravy.", recipeId: GRAVY, n: 1.5 }])).toBe(false);
    expect(isNoteLinks([{ text: "Gravy.", recipeId: GRAVY, n: -1 }])).toBe(false);
    expect(isNoteLinks([{ text: "Gravy.", recipeId: GRAVY, extra: true }])).toBe(false);
    expect(isNoteLinks([{ text: "x".repeat(RECIPE_RULES.notesLength + 1), recipeId: GRAVY }])).toBe(
      false,
    );
    const many = Array.from({ length: RECIPE_RULES.linesPerList + 1 }, () => ({
      text: "a",
      recipeId: GRAVY,
    }));
    expect(isNoteLinks(many)).toBe(false);
    const long = Array.from({ length: 11 }, () => ({ text: "x".repeat(2000), recipeId: GRAVY }));
    expect(isNoteLinks(long)).toBe(false);
  });
});
