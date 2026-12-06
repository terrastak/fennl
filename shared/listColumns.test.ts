import { describe, expect, it } from "vitest";
import {
  addColumn,
  columnWidths,
  fitColumns,
  isDefaultColumns,
  isListColumns,
  LIST_COLUMNS_DEFAULT,
  moveColumn,
  parseListColumns,
  placeColumn,
  removeColumn,
  type ListColumn,
} from "./listColumns";

describe("the recipe list's columns (U43 part 2)", () => {
  it("start with Fennl's own", () => {
    expect(parseListColumns(null)).toEqual(LIST_COLUMNS_DEFAULT);
    expect(parseListColumns("not json")).toEqual(LIST_COLUMNS_DEFAULT);
    expect(LIST_COLUMNS_DEFAULT.columns).toEqual(["time", "rating", "source", "favorite"]);
    expect(isDefaultColumns(LIST_COLUMNS_DEFAULT)).toBe(true);
  });

  it("take only a whole, correct choice", () => {
    expect(isListColumns({ columns: ["serves", "time"], categories: false })).toBe(true);
    expect(isListColumns({ columns: [], categories: true })).toBe(true);
    expect(isListColumns({ columns: ["time", "time"], categories: true })).toBe(false);
    expect(isListColumns({ columns: ["calories"], categories: true })).toBe(false);
    expect(isListColumns({ columns: ["time"] })).toBe(false);
    expect(isListColumns({ columns: ["time"], categories: true, extra: 1 })).toBe(false);
    expect(isListColumns(["time"])).toBe(false);
    expect(parseListColumns('{"columns":["serves"],"categories":false}')).toEqual({
      columns: ["serves"],
      categories: false,
    });
  });

  it("move, place, add after and remove", () => {
    const cols: ListColumn[] = ["time", "rating", "made", "favorite"];
    expect(moveColumn(cols, "made", -1)).toEqual(["time", "made", "rating", "favorite"]);
    expect(moveColumn(cols, "made", 1)).toEqual(["time", "rating", "favorite", "made"]);
    expect(moveColumn(cols, "time", -1)).toBe(cols);
    expect(moveColumn(cols, "favorite", 1)).toBe(cols);
    expect(placeColumn(cols, "favorite", 0)).toEqual(["favorite", "time", "rating", "made"]);
    expect(placeColumn(cols, "time", 9)).toEqual(["rating", "made", "favorite", "time"]);
    expect(addColumn(cols, "serves", "rating")).toEqual([
      "time",
      "rating",
      "serves",
      "made",
      "favorite",
    ]);
    expect(addColumn(cols, "serves")).toEqual([...cols, "serves"]);
    expect(addColumn(cols, "time", "made")).toBe(cols);
    expect(removeColumn(cols, "rating")).toEqual(["time", "made", "favorite"]);
  });

  it("leave columns off from the right when the row is too narrow, never squeezing the title", () => {
    const layout = { fixedRem: 5, gapRem: 1, titleRem: 14 };
    const cols: ListColumn[] = ["time", "rating", "made", "favorite"];
    // 16px to a rem. Every column: 6.5 + 6 + 9.5 + 1.25 and a gap each = 27.25 rem.
    expect(fitColumns(cols, 50 * 16, 16, layout)).toEqual(cols);
    // 40 rem leaves 21 for columns: time (7.5) and stars (7) fit, last made (10.5) doesn't.
    expect(fitColumns(cols, 40 * 16, 16, layout)).toEqual(["time", "rating"]);
    expect(fitColumns(cols, 20 * 16, 16, layout)).toEqual([]);
  });
});

describe("the source column's width (U43 part 3)", () => {
  const layout = { fixedRem: 5.75, gapRem: 1, titleRem: 14 };
  const cols = LIST_COLUMNS_DEFAULT.columns;
  // 16px to a rem. The columns and their gaps: 6.5 + 6 + 10 + 1.25 + 4 = 27.75 rem.

  it("grows into spare room up to the longest source, after the title's comfort", () => {
    // 62 rem: 62 - 5.75 - 27.75 - 14 = 14.5 spare; the title takes 4 (to 18), the source 7.5.
    const widths = columnWidths(cols, 62 * 16, 16, layout, { titleRem: 18, sourceRem: 17.5 });
    expect(widths.source).toBe(17.5);
    expect(widths.time).toBe(6.5);
  });

  it("never past the longest source or 32 rem, and never squeezing the title", () => {
    expect(columnWidths(cols, 120 * 16, 16, layout, { titleRem: 10, sourceRem: 40 }).source).toBe(
      32,
    );
    // No spare room: its set width, and the longer ones wrap.
    expect(columnWidths(cols, 48 * 16, 16, layout, { titleRem: 30, sourceRem: 30 }).source).toBe(
      10,
    );
    // Short sources: no wider than they need.
    expect(columnWidths(cols, 120 * 16, 16, layout, { titleRem: 10, sourceRem: 8 }).source).toBe(
      10,
    );
  });

  it("leaves the rest alone when the source isn't shown", () => {
    const widths = columnWidths(["time", "rating"], 120 * 16, 16, layout, {
      titleRem: 10,
      sourceRem: 30,
    });
    expect(widths.source).toBe(10);
  });
});
