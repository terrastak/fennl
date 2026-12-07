import { describe, expect, it } from "vitest";
import { isLinkOnly, stepNumbersOf } from "./stepNumbers";

const A = "11111111-1111-4111-8111-111111111111";

describe("step numbers", () => {
  it("leaves out headings and lines that are only a link", () => {
    const steps = [
      { id: "a", text: "Cool the cookies.", heading: false },
      { id: "h", text: "Also recommended:", heading: true },
      {
        id: "b",
        text: "Southern Caramel Cake.",
        heading: false,
        links: [{ words: "Southern Caramel Cake", recipeId: A }],
      },
      {
        id: "c",
        text: "Serve with the cake.",
        heading: false,
        links: [{ words: "the cake", recipeId: A }],
      },
    ];
    expect(isLinkOnly(steps[2]!)).toBe(true);
    expect(isLinkOnly(steps[3]!)).toBe(false);
    expect([...stepNumbersOf(steps)]).toEqual([
      ["a", 1],
      ["c", 2],
    ]);
  });
});
