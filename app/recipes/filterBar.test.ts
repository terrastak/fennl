import { describe, expect, it } from "vitest";
import {
  BAR_GROUPS,
  barChips,
  barFiltersOn,
  clearBarFilters,
  layoutLines,
  removeChip,
  unsetGroups,
  type LineMeasure,
} from "./filterBar";
import { NO_FILTERS, type RecipeFilters } from "./filters";

const f = (over: Partial<RecipeFilters>): RecipeFilters => ({ ...NO_FILTERS, ...over });
const pathOf = (key: string) =>
  ({ mexican: "Mexican", soup: "Soup", "desserts › cakes": "Desserts › Cakes" })[key] ?? key;

describe("barChips", () => {
  it("is empty with nothing set beyond the category", () => {
    expect(barChips(f({ category: "mexican" }), pathOf)).toEqual([]);
  });

  it("gives one chip per thing set, in the groups' order, with its words", () => {
    const chips = barChips(
      f({
        photo: true,
        with: ["Demerara brown sugar"],
        without: ["fresh cilantro", "mushrooms"],
        made: "old",
        maxMinutes: 45,
        rating: "4",
        minServings: 6,
        alsoIn: ["mexican", "soup"],
        anyCategory: true,
        notIn: ["desserts › cakes"],
        source: " Nana ",
        nutrition: true,
      }),
      pathOf,
    );
    expect(chips.map((c) => [c.key, c.group, c.lead, c.value])).toEqual([
      ["time", "time", "", "45 min or less"],
      ["rating", "rating", "", "4 stars and up"],
      ["made", "made", "", "Not made in the last 90 days"],
      ["serves", "serves", "", "Serves 6 or more"],
      ["with:demerara brown sugar", "ingredients", "With", "Demerara brown sugar"],
      ["without:fresh cilantro", "ingredients", "Without", "fresh cilantro"],
      ["without:mushrooms", "ingredients", "Without", "mushrooms"],
      ["also", "categories", "Also in", "Mexican or Soup"],
      ["notin", "categories", "Not in", "Desserts › Cakes"],
      ["source", "more", "From", "Nana"],
      ["photo", "more", "", "Has a photo"],
      ["nutrition", "more", "", "Has nutrition"],
    ]);
    expect(chips[4]!.text).toBe("With Demerara brown sugar");
    expect(chips[0]!.text).toBe("45 min or less");
    expect(chips.every((c) => !c.added)).toBe(true);
  });

  it("joins categories with “and” when a recipe must be in all of them", () => {
    const [chip] = barChips(f({ alsoIn: ["mexican", "soup"] }), pathOf);
    expect(chip!.text).toBe("Also in Mexican and Soup");
  });

  it("says times as the choices do, and favorites in words", () => {
    expect(barChips(f({ maxMinutes: 90 }), pathOf)[0]!.value).toBe("1½ hr or less");
    expect(barChips(f({ rating: "favorite" }), pathOf)[0]!.value).toBe("My favorites");
  });

  it("marks what a saved search doesn't have as added", () => {
    const saved = f({ maxMinutes: 45, with: ["Lime"] });
    const chips = barChips(
      f({ maxMinutes: 45, with: ["lime", "cumin"], rating: "favorite" }),
      pathOf,
      saved,
    );
    expect(chips.map((c) => [c.key, c.added])).toEqual([
      ["time", false],
      ["rating", true],
      ["with:lime", false],
      ["with:cumin", true],
    ]);
    // A changed choice counts as added too.
    expect(barChips(f({ maxMinutes: 30 }), pathOf, saved)[0]!.added).toBe(true);
  });
});

describe("removeChip", () => {
  const all = f({
    category: "mexican",
    maxMinutes: 30,
    rating: "5",
    made: "never",
    minServings: 4,
    with: ["Lime", "cumin"],
    without: ["nuts"],
    alsoIn: ["soup"],
    anyCategory: true,
    notIn: ["desserts › cakes"],
    source: "Nana",
    photo: true,
    nutrition: true,
  });

  it("takes away just that part", () => {
    expect(removeChip(all, "time").maxMinutes).toBeNull();
    expect(removeChip(all, "rating").rating).toBe("");
    expect(removeChip(all, "made").made).toBe("");
    expect(removeChip(all, "serves").minServings).toBeNull();
    expect(removeChip(all, "with:lime").with).toEqual(["cumin"]);
    expect(removeChip(all, "without:nuts").without).toEqual([]);
    expect(removeChip(all, "also")).toMatchObject({ alsoIn: [], anyCategory: false });
    expect(removeChip(all, "notin").notIn).toEqual([]);
    expect(removeChip(all, "source").source).toBe("");
    expect(removeChip(all, "photo").photo).toBe(false);
    expect(removeChip(all, "nutrition").nutrition).toBe(false);
    // The category and everything else stay.
    expect(removeChip(all, "with:lime")).toEqual({ ...all, with: ["cumin"] });
  });

  it("works with each chip barChips gives", () => {
    let left = all;
    for (const c of barChips(all, pathOf)) left = removeChip(left, c.key);
    expect(left).toEqual(clearBarFilters(all));
    expect(barFiltersOn(left)).toBe(false);
  });
});

describe("unsetGroups, barFiltersOn and clearBarFilters", () => {
  it("lists the groups with nothing set", () => {
    const chips = barChips(f({ maxMinutes: 30, photo: true, with: ["lime"] }), pathOf);
    expect(unsetGroups(chips, true)).toEqual(["rating", "made", "serves", "categories"]);
    expect(unsetGroups([], false)).toEqual([
      "time",
      "rating",
      "made",
      "serves",
      "ingredients",
      "more",
    ]);
  });

  it("shows the bar for anything beyond the category", () => {
    expect(barFiltersOn(f({ category: "mexican" }))).toBe(false);
    expect(barFiltersOn(f({ alsoIn: ["soup"] }))).toBe(true);
    expect(barFiltersOn(f({ source: "Nana" }))).toBe(true);
  });

  it("clears everything but the category", () => {
    expect(clearBarFilters(f({ category: "mexican", rating: "4", with: ["lime"] }))).toEqual(
      f({ category: "mexican" }),
    );
  });
});

describe("layoutLines (U40)", () => {
  const measure = (over: Partial<LineMeasure>): LineMeasure => ({
    gap: 8,
    bottom: 500,
    above: 600,
    below: 1000,
    set: [],
    unset: [],
    add: 100,
    clear: 60,
    ...over,
  });
  const set = (...widths: number[]) => widths.map((width, i) => ({ key: `c${i}`, width }));
  const groups = (...widths: number[]) =>
    widths.map((width, i) => ({ group: BAR_GROUPS[(i + 1) % BAR_GROUPS.length] ?? "more", width }));

  it("puts everything on the line beside Filters when it fits", () => {
    expect(layoutLines(measure({ set: set(150, 150), unset: groups(80) }))).toEqual({
      above: [],
      bottom: ["set:c0", "set:c1", "unset:rating", "clear"],
      below: [],
      folded: false,
      wide: false,
    });
    // Nothing set: no Clear all.
    expect(layoutLines(measure({ unset: groups(80, 80) })).bottom).toEqual([
      "unset:rating",
      "unset:made",
    ]);
  });

  it("fills the line beside Filters from the end, the rest going on the lines above", () => {
    const layout = layoutLines(measure({ set: set(200, 200, 200, 200), unset: groups(80, 80) }));
    // Three lines are needed; they're balanced, so none is left with one chip.
    expect(layout).toEqual({
      above: [
        ["set:c0", "set:c1"],
        ["set:c2", "set:c3"],
      ],
      bottom: ["unset:rating", "unset:made", "clear"],
      below: [],
      folded: false,
      wide: false,
    });
  });

  it("balances two lines rather than leaving one chip on its own above", () => {
    // Seven groups, nothing set: six would fit beside Filters, leaving Time alone above.
    const layout = layoutLines(
      measure({ bottom: 560, unset: groups(70, 80, 95, 80, 110, 105, 70) }),
    );
    expect(layout.above).toHaveLength(1);
    expect(layout.above[0]?.length).toBeGreaterThan(1);
    expect(layout.above.flat().length + layout.bottom.length).toBe(7);
  });

  it("uses at most two lines above, top first", () => {
    const layout = layoutLines(measure({ set: set(290, 290, 290, 290, 290), unset: [] }));
    expect(layout.above).toEqual([
      ["set:c0", "set:c1"],
      ["set:c2", "set:c3"],
    ]);
    expect(layout.bottom).toEqual(["set:c4", "clear"]);
    expect(layout.below).toEqual([]);
  });

  it("folds the groups not set into + Add filter only when three lines can't hold them", () => {
    const fits = layoutLines(measure({ set: set(290, 290, 290), unset: groups(100, 100, 100) }));
    expect(fits.folded).toBe(false);
    const full = layoutLines(
      measure({ set: set(290, 290, 290, 290, 290), unset: groups(100, 100, 100, 100) }),
    );
    expect(full.folded).toBe(true);
    expect(full.above.length).toBeLessThanOrEqual(2);
    expect(full.below).toEqual([]);
    expect([...full.above.flat(), ...full.bottom]).toContain("add");
  });

  it("reaches on over Filters only when that saves a line below", () => {
    const narrow = measure({ bottom: 300, above: 300, set: set(250, 250, 250, 250) });
    expect(layoutLines(narrow).below).toHaveLength(1);
    const wide = layoutLines({ ...narrow, aboveWide: 520 });
    expect(wide).toMatchObject({ wide: true, below: [] });
    expect([...wide.above.flat(), ...wide.bottom]).toHaveLength(5);
    // Not needed: the lines keep to the chips' edge.
    expect(layoutLines({ ...narrow, set: set(250, 250), aboveWide: 520 }).wide).toBe(false);
  });

  it("goes on below only when what's on needs more than three lines", () => {
    const layout = layoutLines(
      measure({ bottom: 300, above: 300, set: set(250, 250, 250, 250), unset: groups(80) }),
    );
    expect(layout.above).toEqual([["set:c0"], ["set:c1"]]);
    expect(layout.bottom).toEqual(["set:c2"]);
    expect(layout.below).toEqual([["set:c3", "add", "clear"]]);
    expect(layout.folded).toBe(true);
  });

  it("uses no lines above when there's no room beside the heading", () => {
    const layout = layoutLines(measure({ bottom: 300, above: 0, set: set(250, 250) }));
    expect(layout.above).toEqual([]);
    expect(layout.bottom).toEqual(["set:c0"]);
    expect(layout.below).toEqual([["set:c1", "clear"]]);
  });
});

describe("the import chip (U33)", () => {
  it("shows when the list is one import's recipes, and its ✕ takes it away", () => {
    const filters = { ...NO_FILTERS, importRun: "2026-12-01T20:40:12.345Z" };
    const chip = barChips(filters, () => "").find((c) => c.key === "import");
    expect(chip).toMatchObject({ group: "more", lead: "Imported" });
    expect(removeChip(filters, "import").importRun).toBe("");
    expect(clearBarFilters(filters).importRun).toBe("");
  });
});
