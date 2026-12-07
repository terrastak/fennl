import { describe, expect, it } from "vitest";
import { showIngredient, showStep } from "../../shared/scale";
import { stepParts } from "../timers/stepParts";
import { withWordLinks, type LinePart } from "./linkedWords";

const A = "11111111-1111-4111-8111-111111111111";
const words = (parts: LinePart[]) =>
  parts.map((p) =>
    "time" in p
      ? "[time]"
      : `${p.recipeId ? "<" : ""}${p.line.pieces.map((x) => x.text).join("")}${p.recipeId ? ">" : ""}`,
  );

describe("withWordLinks", () => {
  it("finds linked words in a scaled line", () => {
    const text = "1 cup BBQ sauce";
    const shown = showIngredient(text, { factor: 2, units: "written" });
    const out = withWordLinks(text, [{ line: shown }], [{ words: "BBQ sauce", recipeId: A }]);
    expect(words(out.parts)).toEqual(["2 cups ", "<BBQ sauce>"]);
    expect(out.parts[0] && "line" in out.parts[0] && out.parts[0].line.changed).toBe(true);
    expect(out.missing).toEqual([]);
  });

  it("works around a step's times and keeps the n-th time words appear", () => {
    const text = "Make the butter, bake 10 minutes, then spread the butter.";
    const parts = stepParts(text, (w) => showStep(w, { factor: 1, units: "written" }))!;
    const out = withWordLinks(text, parts, [{ words: "the butter", recipeId: A, n: 1 }]);
    expect(words(out.parts)).toEqual([
      "Make the butter, bake ",
      "[time]",
      ", then spread ",
      "<the butter>",
      ".",
    ]);
  });

  it("leaves a link it can't find to be named after the line", () => {
    const text = "1 cup sauce";
    const shown = showIngredient(text, { factor: 2, units: "written" });
    const out = withWordLinks(text, [{ line: shown }], [{ words: "1 cup", recipeId: A }]);
    expect(out.missing).toEqual([A]);
    expect(words(out.parts)).toEqual(["2 cups sauce"]);
  });
});
