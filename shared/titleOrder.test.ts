import { describe, expect, it } from "vitest";
import { compareTitles, LETTERS, titleLetter } from "./titleOrder";

describe("the recipe list's A to Z", () => {
  it("files a title under its first letter, accents and quotes aside", () => {
    expect(titleLetter("Éclairs")).toBe("E");
    expect(titleLetter("ñoquis")).toBe("N");
    expect(titleLetter("Ötztal Dumplings")).toBe("O");
    expect(titleLetter("Æbleskiver")).toBe("A");
    expect(titleLetter("“Best” Brownies")).toBe("B");
    expect(titleLetter("'Nduja Pasta")).toBe("N");
    expect(titleLetter("  (Easy) Granola")).toBe("E");
    expect(titleLetter("The Best Brownies")).toBe("T");
  });

  it("files numbers, other alphabets and empty titles under #", () => {
    expect(titleLetter("10-Minute Salsa")).toBe("#");
    expect(titleLetter("Σουβλάκι")).toBe("#");
    expect(titleLetter("親子丼")).toBe("#");
    expect(titleLetter("")).toBe("#");
    expect(titleLetter("!!!")).toBe("#");
    expect(LETTERS.at(-1)).toBe("#");
  });

  it("orders by letter, # last, ignoring accents, capitals and punctuation at the start", () => {
    const titles = [
      "10-Minute Salsa",
      "zucchini bread",
      "Éclairs",
      "“Best” Brownies",
      "Apple Pie",
      "親子丼",
      "eggs Benedict",
      "Banana Bread",
      "2 Egg Omelette",
      "'Nduja Pasta",
      "Nachos",
    ];
    expect([...titles].sort(compareTitles)).toEqual([
      "Apple Pie",
      "Banana Bread",
      "“Best” Brownies",
      "Éclairs",
      "eggs Benedict",
      "Nachos",
      "'Nduja Pasta",
      "zucchini bread",
      "2 Egg Omelette",
      "10-Minute Salsa",
      "親子丼",
    ]);
  });
});
