import { describe, expect, it } from "vitest";
import { daysToFull, historyWatch, type HistoryCount } from "./historyWatch";

const NOW = Date.parse("2026-12-18T03:00:00Z");
const recipe = (over: Partial<HistoryCount>): HistoryCount => ({
  ownerId: "june",
  count: 10,
  recent: 0,
  trimmed: false,
  limit: 50,
  ...over,
});

describe("daysToFull", () => {
  it("works out when a recipe's history fills at its recent pace", () => {
    expect(daysToFull(recipe({ count: 50 }))).toBe(0);
    expect(daysToFull(recipe({ count: 3, trimmed: true }))).toBe(0);
    // 45 kept, 9 in 90 days: one every 10 days, 5 to go.
    expect(daysToFull(recipe({ count: 45, recent: 9 }))).toBe(50);
    expect(daysToFull(recipe({ count: 45, recent: 0 }))).toBeNull();
    // Too slow to fill within a year.
    expect(daysToFull(recipe({ count: 10, recent: 1 }))).toBeNull();
    expect(daysToFull(recipe({ count: 49, limit: null }))).toBeNull();
  });
});

describe("historyWatch", () => {
  it("counts recipes full and near, forecasts, and lists people full first", () => {
    const watch = historyWatch(
      [
        recipe({ ownerId: "june", count: 50, trimmed: true }),
        recipe({ ownerId: "june", count: 42, recent: 0 }),
        recipe({ ownerId: "ann", count: 41, recent: 45 }), // 1 every 2 days: 18 days
        recipe({ ownerId: "bo", count: 20, recent: 30 }), // 1 every 3 days: 90 days
        recipe({ ownerId: "cy", count: 12, recent: 2 }), // a year and more
        recipe({ ownerId: "dee", count: 45, limit: null }),
      ],
      NOW,
    );
    expect(watch).toMatchObject({ full: 1, near: 2, within30: 1, within365: 2 });
    expect(watch.soonest).toBe("2027-01-05");
    expect(watch.people).toEqual([
      { userId: "june", full: 1, near: 1, soonest: null },
      { userId: "ann", full: 0, near: 1, soonest: "2027-01-05" },
      { userId: "bo", full: 0, near: 0, soonest: "2027-03-18" },
    ]);
  });
});
