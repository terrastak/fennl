import { describe, expect, it } from "vitest";
import type { RecipeSummary } from "../sync/dbProtocol";
import { preloadOrder } from "./useCoverPreload";

function recipe(id: string, over: Partial<RecipeSummary> = {}): RecipeSummary {
  return {
    id,
    title: id,
    ownerUserId: "me",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    totalMinutes: null,
    categories: [],
    addedBy: null,
    myRating: null,
    favorite: false,
    cover: { hash: `h-${id}`, width: 10, height: 10 },
    prepMinutes: null,
    cookMinutes: null,
    servings: null,
    sourceName: null,
    hasNutrition: false,
    lastMadeOn: null,
    importRun: null,
    ...over,
  };
}

describe("the order covers are fetched in (U34)", () => {
  const cards = [
    recipe("a"),
    recipe("b", { lastMadeOn: "2026-11-01" }),
    recipe("c", { favorite: true }),
    recipe("d", { cover: null }),
    recipe("e"),
    recipe("f", { lastMadeOn: "2026-11-20" }),
  ];

  it("on a computer: near the screen, then favorites, then the most recently made, then the rest", () => {
    expect(preloadOrder(cards, new Set(["e"]), true)).toEqual(["h-e", "h-c", "h-f", "h-b", "h-a"]);
  });

  it("on a phone: only the recipes near the screen", () => {
    expect(preloadOrder(cards, new Set(["a", "d", "e"]), false)).toEqual(["h-a", "h-e"]);
  });
});
