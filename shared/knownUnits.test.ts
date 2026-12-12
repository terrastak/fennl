import { describe, expect, it } from "vitest";
import { settleKnownUnits, type AiLine } from "./aiAnswer";
import { standardCups } from "./ingredients";

// "c." as cups in every import, and known units never a reason to mark a line (owner's
// requests 2026-12-12).

describe("standardCups", () => {
  it("writes c and c. after an amount as cup or cups", () => {
    expect(standardCups("3/4 c. oats", "ingredient")).toBe("3/4 cup oats");
    expect(standardCups("1 1/2 c sugar", "ingredient")).toBe("1 1/2 cups sugar");
    expect(standardCups("2 C milk", "ingredient")).toBe("2 cups milk");
    expect(standardCups("Pour in 1 c. Stir well.", "step")).toBe("Pour in 1 cup. Stir well.");
  });

  it("leaves everything else, an oven in Celsius included", () => {
    expect(standardCups("Add a c", "ingredient")).toBe("Add a c");
    expect(standardCups("1/2 tsp. salt", "ingredient")).toBe("1/2 tsp. salt");
    expect(standardCups("Bake at 180 c for 20 minutes.", "step")).toBe(
      "Bake at 180 c for 20 minutes.",
    );
    expect(standardCups("Preheat to 200 C. Grease a pan.", "step")).toBe(
      "Preheat to 200 C. Grease a pan.",
    );
  });
});

describe("settleKnownUnits", () => {
  const line = (unsure: string[], confidence: AiLine["confidence"] = "medium"): AiLine => ({
    text: "1 Tbsp sugar and 2 c. flour",
    heading: false,
    confidence,
    unsure,
  });

  it("drops known units from typed text, and a line with nothing else left is sure", () => {
    expect(settleKnownUnits(line(["Tbsp", "c."]), "text")).toMatchObject({
      unsure: [],
      confidence: "high",
    });
    expect(settleKnownUnits(line(["c.", "2"]), "website")).toMatchObject({
      unsure: ["2"],
      confidence: "medium",
    });
  });

  it("knows t and T, keeps l (it can be a 1), and leaves pictures alone", () => {
    expect(settleKnownUnits(line(["T", "t"]), "text")).toMatchObject({ confidence: "high" });
    expect(settleKnownUnits(line(["l"]), "text").unsure).toEqual(["l"]);
    expect(settleKnownUnits(line(["Tbsp"]), "photo").unsure).toEqual(["Tbsp"]);
  });
});
