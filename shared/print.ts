import { isStepIngredients, type StepIngredientsChoice } from "./stepAmounts";
import { MAX_LINK_DEPTH } from "./subRecipes";

// Printing recipes (phase F6): the choices of what goes on paper, kept with the account so they
// follow the person to every device, and which recipes a printout holds: the ones chosen, each
// followed by the recipes it links to when those are printed too.

// The layout is a full page in one of four text sizes, or a recipe card (owner's choices
// 2026-12-22: the size and the columns chosen apart, and "Fit to page"). Kept as one value, as
// before, so choices saved by an earlier version still read the same.
export const PRINT_LAYOUTS = ["standard", "large", "compact", "fit", "card4x6", "card3x5"] as const;
export type PrintLayout = (typeof PRINT_LAYOUTS)[number];

/** A full page's text sizes, in the order offered. */
export const PAGE_SIZES = ["compact", "standard", "large", "fit"] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

export const SIZE_NAMES: Record<PageSize, string> = {
  compact: "Small",
  standard: "Standard",
  large: "Large",
  fit: "Fit to page",
};

/** The paper: a full page (in its text size) or a recipe card. */
export const PAPERS = ["page", "card4x6", "card3x5"] as const;
export type Paper = (typeof PAPERS)[number];

export const PAPER_NAMES: Record<Paper, string> = {
  page: "Full page",
  card4x6: "Recipe card, 4×6",
  card3x5: "Recipe card, 3×5",
};

export const PRINT_COLUMNS = ["two", "one"] as const;
export type PrintColumns = (typeof PRINT_COLUMNS)[number];

export const COLUMN_NAMES: Record<PrintColumns, string> = {
  two: "Two columns",
  one: "One column",
};

export const paperOf = (layout: PrintLayout): Paper =>
  layout === "card4x6" || layout === "card3x5" ? layout : "page";

/** What a printout holds. Every switch is the person's, kept with their account. */
export interface PrintOptions {
  layout: PrintLayout;
  /**
   * On a full page: the ingredients beside the directions ("two") or above them ("one"). Recipe
   * cards always have two.
   */
  columns: PrintColumns;
  /**
   * How the steps show the ingredients they use (U70): null until chosen for printing, which
   * prints them as the person reads them on screen.
   */
  steps: StepIngredientsChoice | null;
  /** The cover photo (never on recipe cards: there's no room). */
  photo: boolean;
  /** Notes: the recipe's own, and those added in Fennl, signed (U7). */
  notes: boolean;
  /** The household's stars. */
  household: boolean;
  /** Nutrition per serving, when the recipe has some and it isn't hidden in Settings (F4). */
  nutrition: boolean;
  /** A QR code that opens the recipe in Fennl, for whoever may see it. */
  qr: boolean;
  /** The recipes its ingredients link to (F3), each on its own page after it. */
  linked: boolean;
  /** A contents page at the front of a booklet. */
  contents: boolean;
}

/** The choices before anyone changes them (owner's choices 2026-10-23: the QR code on). */
export const DEFAULT_PRINT: PrintOptions = {
  layout: "standard",
  columns: "two",
  steps: null,
  photo: true,
  notes: true,
  household: true,
  nutrition: false,
  qr: true,
  linked: true,
  contents: false,
};

/** At most this many recipes in one printout (owner's choice 2026-10-23). */
export const MAX_PRINT_RECIPES = 200;

export const isPrintLayout = (value: unknown): value is PrintLayout =>
  PRINT_LAYOUTS.includes(value as PrintLayout);

const isColumns = (value: unknown): value is PrintColumns =>
  PRINT_COLUMNS.includes(value as PrintColumns);

const SWITCHES = [
  "photo",
  "notes",
  "household",
  "nutrition",
  "qr",
  "linked",
  "contents",
] as const satisfies readonly (keyof PrintOptions)[];

/**
 * Print choices from what was stored or sent: anything missing or not understood takes its
 * default, so choices added later never break ones kept before.
 */
export function printOptions(value: unknown): PrintOptions {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const options: PrintOptions = { ...DEFAULT_PRINT };
  if (isPrintLayout(v.layout)) options.layout = v.layout;
  // Choices saved before the columns were a choice: large type was printed in one column.
  options.columns = isColumns(v.columns) ? v.columns : options.layout === "large" ? "one" : "two";
  if (isStepIngredients(v.steps)) options.steps = v.steps;
  for (const key of SWITCHES) {
    const on = v[key];
    if (typeof on === "boolean") options[key] = on;
  }
  return options;
}

/** Whether a value sent to the server is a whole, correct set of print choices. */
export function isPrintOptions(value: unknown): value is PrintOptions {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  // An earlier version of the app sends no columns, or no choice for the steps.
  const keys = Object.keys(v).filter((k) => k !== "columns" && k !== "steps");
  return (
    keys.length === SWITCHES.length + 1 &&
    isPrintLayout(v.layout) &&
    (v.columns === undefined || isColumns(v.columns)) &&
    (v.steps === undefined || v.steps === null || isStepIngredients(v.steps)) &&
    SWITCHES.every((key) => typeof v[key] === "boolean")
  );
}

/** Fit to page: the text as large as fits each recipe on one page, from Small to Large. */
export const FIT_RANGE = { min: 9 / 10.5, max: 15 / 10.5 } as const;

/** A recipe card: small paper, no photo. */
export const isCard = (layout: PrintLayout) => layout === "card4x6" || layout === "card3x5";

/** One recipe in a printout, and the recipe it's printed for when it came in by a link. */
export interface PrintItem {
  id: string;
  /** The recipe whose ingredient links to this one, when it's printed because of that. */
  linkedFrom: string | null;
}

/**
 * The recipes a printout holds, in order: each one chosen, followed (when linked recipes are
 * printed too) by the recipes it links to, as deep as a recipe page expands them. Every recipe
 * is printed once, where it first comes (a linked recipe also chosen is printed where chosen),
 * and the whole stays within the limit, the chosen recipes first.
 */
export function printOrder(
  chosen: readonly string[],
  linksOf: (id: string) => readonly string[],
  withLinked: boolean,
  max = MAX_PRINT_RECIPES,
): PrintItem[] {
  const picked = [...new Set(chosen)].slice(0, max);
  const seen = new Set(picked);
  let room = max - picked.length;
  const order: PrintItem[] = [];
  const follow = (id: string, depth: number) => {
    if (!withLinked || depth >= MAX_LINK_DEPTH) return;
    for (const linked of linksOf(id)) {
      if (seen.has(linked) || room <= 0) continue;
      seen.add(linked);
      room--;
      order.push({ id: linked, linkedFrom: id });
      follow(linked, depth + 1);
    }
  };
  for (const id of picked) {
    order.push({ id, linkedFrom: null });
    follow(id, 0);
  }
  return order;
}
