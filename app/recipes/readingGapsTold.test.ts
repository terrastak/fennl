import { describe, expect, it } from "vitest";
import type { GapRecord } from "../../shared/readingRecord";
import type { SyncChange } from "../../shared/sync";
import { listsOf, untoldToday } from "./readingGapsTold";

// U28 choice 7: each wording at most once a day from a device.

const boil: GapRecord = {
  wording: "Boil hard for 1:30.",
  reason: "number-form",
  list: "directions",
};
const ladles: GapRecord = {
  wording: "2 ladles stock",
  reason: "unit-unknown",
  list: "ingredients",
};

describe("at most once a day", () => {
  it("sends what wasn't told today, and remembers it", () => {
    const first = untoldToday([boil, ladles], null, "2026-11-30");
    expect(first.send).toEqual([boil, ladles]);
    const again = untoldToday([boil, ladles], first.next, "2026-11-30");
    expect(again.send).toEqual([]);
  });

  it("starts again the next day", () => {
    const first = untoldToday([boil], null, "2026-11-30");
    expect(untoldToday([boil], first.next, "2026-12-01").send).toEqual([boil]);
    expect(untoldToday([boil], first.next, "2026-12-01").next).toEqual({
      day: "2026-12-01",
      told: [expect.any(String)],
    });
  });

  it("tells the same words in the other list or for another reason apart", () => {
    const first = untoldToday([boil], null, "2026-11-30");
    expect(
      untoldToday([{ ...boil, list: "ingredients" }], first.next, "2026-11-30").send,
    ).toHaveLength(1);
  });

  it("sends at most the limit, remembering only what it sends", () => {
    const { send, next } = untoldToday([boil, ladles], null, "2026-11-30", 1);
    expect(send).toEqual([boil]);
    expect(untoldToday([ladles], next, "2026-11-30").send).toEqual([ladles]);
  });
});

describe("the lists in a save", () => {
  it("takes a recipe change's lists, when it has them", () => {
    const line = { id: "a", text: "2 ladles stock", heading: false };
    const changes = [
      { kind: "recipe", id: "r1", fields: { ingredients: [line] } },
      { kind: "recipe", id: "r2", fields: { title: "Soup" } },
      { kind: "category", id: "c1", fields: {} },
    ] as unknown as SyncChange[];
    expect(listsOf(changes)).toEqual([{ ingredients: [line], directions: undefined }]);
  });
});
