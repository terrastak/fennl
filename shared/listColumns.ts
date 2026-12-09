// The recipe list's columns on a larger screen (U43 part 2, owner's choices 2026-12-05): the
// person's own, added, removed and put in order from a right-click on a column's value or from
// ⋯ › Columns…, kept with the account so they follow the person to every computer. There are no
// headings: a value says what it is where it could be unclear ("Prep 10 min", "Serves 4").
// In a window too narrow for them all the title is never squeezed: columns are left off from the
// right-hand end until the rest fit.

export const LIST_COLUMNS = [
  "time",
  "prep",
  "cook",
  "rating",
  "made",
  "serves",
  "source",
  "added",
  "by",
  "favorite",
] as const;

export type ListColumn = (typeof LIST_COLUMNS)[number];

export interface ListColumns {
  /** The columns shown, in order, after the photo and title. */
  columns: ListColumn[];
  /** The recipe's categories under its title. */
  categories: boolean;
}

/** Fennl's columns, where a new account starts and "Put back Fennl's columns" returns. */
export const LIST_COLUMNS_DEFAULT: ListColumns = {
  columns: ["time", "rating", "source", "favorite"],
  categories: true,
};

/** What each column is called in the menus. */
export const COLUMN_NAMES: Record<ListColumn, string> = {
  time: "Total time",
  prep: "Prep time",
  cook: "Cook time",
  rating: "Your stars",
  made: "Last made",
  serves: "Serves",
  source: "Source",
  added: "Date added",
  by: "Added by",
  favorite: "Favorite",
};

/** How wide each column is, in rem: room for its longest usual value. */
export const COLUMN_WIDTHS: Record<ListColumn, number> = {
  time: 6.5,
  prep: 7.5,
  cook: 8,
  rating: 6,
  made: 9.5,
  serves: 6.5,
  source: 10,
  added: 7.5,
  by: 7.5,
  favorite: 1.25,
};

/** The list's orders a column can sort by (U43: total time, stars, last made; date added). */
export type ColumnSort = "time" | "rating" | "made" | "newest";

export const COLUMN_SORTS: Partial<Record<ListColumn, ColumnSort>> = {
  time: "time",
  rating: "rating",
  made: "made",
  added: "newest",
};

export function isListColumn(value: unknown): value is ListColumn {
  return typeof value === "string" && (LIST_COLUMNS as readonly string[]).includes(value);
}

/** A whole, correct choice: known columns, each at most once, and the categories switch. */
export function isListColumns(value: unknown): value is ListColumns {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 2 || typeof v.categories !== "boolean") return false;
  const columns = v.columns;
  return (
    Array.isArray(columns) &&
    columns.length <= LIST_COLUMNS.length &&
    columns.every(isListColumn) &&
    new Set(columns).size === columns.length
  );
}

/** The account's columns from what's stored (JSON, or null until first changed). */
export function parseListColumns(stored: string | null | undefined): ListColumns {
  if (!stored) return LIST_COLUMNS_DEFAULT;
  try {
    const value: unknown = JSON.parse(stored);
    return isListColumns(value) ? value : LIST_COLUMNS_DEFAULT;
  } catch {
    return LIST_COLUMNS_DEFAULT;
  }
}

/** The same choice as Fennl's own. */
export function isDefaultColumns(value: ListColumns): boolean {
  return (
    value.categories === LIST_COLUMNS_DEFAULT.categories &&
    value.columns.join() === LIST_COLUMNS_DEFAULT.columns.join()
  );
}

/** A column moved one place left (-1) or right (1); unchanged at the end it's moving toward. */
export function moveColumn(columns: ListColumn[], column: ListColumn, by: -1 | 1): ListColumn[] {
  const from = columns.indexOf(column);
  const to = from + by;
  if (from < 0 || to < 0 || to >= columns.length) return columns;
  const next = [...columns];
  next.splice(from, 1);
  next.splice(to, 0, column);
  return next;
}

/** A column put at a place in the order (dragging in the Columns panel). */
export function placeColumn(columns: ListColumn[], column: ListColumn, at: number): ListColumn[] {
  const rest = columns.filter((c) => c !== column);
  const place = Math.max(0, Math.min(rest.length, at));
  return [...rest.slice(0, place), column, ...rest.slice(place)];
}

/** A column added right after another (or at the end), if it isn't shown already. */
export function addColumn(
  columns: ListColumn[],
  column: ListColumn,
  after?: ListColumn | null,
): ListColumn[] {
  if (columns.includes(column)) return columns;
  const at = after ? columns.indexOf(after) : -1;
  if (at < 0) return [...columns, column];
  return [...columns.slice(0, at + 1), column, ...columns.slice(at + 1)];
}

export function removeColumn(columns: ListColumn[], column: ListColumn): ListColumn[] {
  return columns.filter((c) => c !== column);
}

/**
 * The columns that fit a row this wide (px), from the left: the title keeps at least
 * `titleRem`, and columns are left off from the right-hand end until the rest fit.
 */
export function fitColumns(
  columns: ListColumn[],
  rowPx: number,
  remPx: number,
  { fixedRem, gapRem, titleRem }: { fixedRem: number; gapRem: number; titleRem: number },
): ListColumn[] {
  const room = rowPx / remPx - fixedRem - titleRem;
  let used = 0;
  const shown: ListColumn[] = [];
  for (const column of columns) {
    used += COLUMN_WIDTHS[column] + gapRem;
    if (used > room) break;
    shown.push(column);
  }
  return shown;
}

/** Room the title is given before the source widens, in rem (about 30 letters on one line). */
export const TITLE_COMFORT_REM = 20;
/** The widest the source column grows, in rem; longer sources wrap onto a second line. */
export const SOURCE_MAX_REM = 32;

/**
 * Each shown column's width in rem (U43 part 3, owner's request 2026-12-06: "when there is
 * sufficient additional space, can Fennl smartly adjust column widths to show as much as
 * possible"). Columns keep their set widths, except the source, which grows into room the row has
 * spare, up to the longest source the list holds (`sourceRem`, measured) and SOURCE_MAX_REM; the
 * title first keeps room for its longest one up to TITLE_COMFORT_REM. The same for every row, so
 * the columns stay lined up; past its width a source wraps onto a second line.
 */
export function columnWidths(
  columns: readonly ListColumn[],
  rowPx: number,
  remPx: number,
  { fixedRem, gapRem, titleRem }: { fixedRem: number; gapRem: number; titleRem: number },
  want: { titleRem: number; sourceRem: number },
): Record<ListColumn, number> {
  const widths = { ...COLUMN_WIDTHS };
  if (!columns.includes("source") || rowPx <= 0) return widths;
  const used = columns.reduce((sum, column) => sum + COLUMN_WIDTHS[column] + gapRem, 0);
  let spare = rowPx / remPx - fixedRem - used - titleRem;
  // The title's comfort first.
  spare -= Math.max(0, Math.min(spare, Math.min(want.titleRem, TITLE_COMFORT_REM) - titleRem));
  const grow = Math.min(spare, Math.min(want.sourceRem, SOURCE_MAX_REM) - COLUMN_WIDTHS.source);
  if (grow > 0) widths.source = COLUMN_WIDTHS.source + Math.floor(grow * 4) / 4;
  return widths;
}
