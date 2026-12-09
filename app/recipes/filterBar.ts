import { people } from "../../shared/quickSearches";
import {
  addedByLabel,
  MINE,
  MADE_LABELS,
  RATING_LABELS,
  shortMinutes,
  importRunLabel,
  activeFilterCount,
  type RecipeFilters,
} from "./filters";

// The filter bar under the list's heading on a computer (U22, owner's choices 2026-11-06), as
// plain data: the chips for what is set, the groups not set, what each chip's ✕ takes away, and
// how the chips fit in at most two lines. The bar itself (FilterBar.tsx) measures the chips in
// the browser and hands the widths to `layoutBar`.

/** The bar's groups, in the order they show. */
export type BarGroup =
  "time" | "rating" | "made" | "serves" | "ingredients" | "categories" | "by" | "more";

export const BAR_GROUPS: BarGroup[] = [
  "time",
  "rating",
  "made",
  "serves",
  "ingredients",
  "categories",
  "by",
  "more",
];

export const GROUP_LABELS: Record<BarGroup, string> = {
  time: "Time",
  rating: "Rating",
  made: "Last made",
  serves: "Serves",
  ingredients: "Ingredients",
  categories: "Categories",
  by: "Added by",
  more: "More",
};

/** One chip for something set: "With **Demerara brown sugar**". */
export interface BarChip {
  /** What its ✕ takes away (`removeChip`): "time", "with:lime", "also", "photo"... */
  key: string;
  group: BarGroup;
  /** The plain words in front ("With", "Also in"), or "". */
  lead: string;
  /** What it is set to, in bold; the only part that may end in "…". */
  value: string;
  /** Its whole words: `lead value`. */
  text: string;
  /** Not in the saved search the heading names: added since it was picked (U20, U22 rule 6). */
  added: boolean;
}

const sameWord = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
const hasWord = (words: string[], word: string) => words.some((w) => sameWord(w, word));

function chip(key: string, group: BarGroup, lead: string, value: string, added: boolean): BarChip {
  return { key, group, lead, value, text: lead ? `${lead} ${value}` : value, added };
}

/**
 * The chips for what is set beyond the category, in the groups' order: one per ingredient word
 * (each its own rule, owner's choice), one for "Also in …" and one for "Not in …" (the "all or
 * any" choice ties a side's categories together). `pathOf` gives a category's full name from its
 * key. `saved` is the saved search the heading names, if any: a chip it doesn't have is `added`.
 */
export function barChips(
  filters: RecipeFilters,
  pathOf: (key: string) => string,
  saved: RecipeFilters | null = null,
): BarChip[] {
  const chips: BarChip[] = [];
  const isNew = (had: boolean) => saved !== null && !had;
  if (filters.maxMinutes !== null) {
    chips.push(
      chip(
        "time",
        "time",
        "",
        `${shortMinutes(filters.maxMinutes)} or less`,
        isNew(saved?.maxMinutes === filters.maxMinutes),
      ),
    );
  }
  if (filters.rating) {
    chips.push(
      chip(
        "rating",
        "rating",
        "",
        RATING_LABELS[filters.rating],
        isNew(saved?.rating === filters.rating),
      ),
    );
  }
  if (filters.made) {
    chips.push(
      chip("made", "made", "", MADE_LABELS[filters.made], isNew(saved?.made === filters.made)),
    );
  }
  if (filters.minServings !== null) {
    chips.push(
      chip(
        "serves",
        "serves",
        "",
        `Serves ${filters.minServings} or more`,
        isNew(saved?.minServings === filters.minServings),
      ),
    );
  }
  for (const word of filters.with) {
    chips.push(
      chip(
        `with:${word.toLocaleLowerCase()}`,
        "ingredients",
        "With",
        word,
        isNew(hasWord(saved?.with ?? [], word)),
      ),
    );
  }
  for (const word of filters.without) {
    chips.push(
      chip(
        `without:${word.toLocaleLowerCase()}`,
        "ingredients",
        "Without",
        word,
        isNew(hasWord(saved?.without ?? [], word)),
      ),
    );
  }
  if (filters.alsoIn.length > 0) {
    const had =
      !!saved &&
      saved.anyCategory === filters.anyCategory &&
      filters.alsoIn.every((key) => saved.alsoIn.includes(key));
    chips.push(
      chip(
        "also",
        "categories",
        "Also in",
        filters.alsoIn.map(pathOf).join(filters.anyCategory ? " or " : " and "),
        isNew(had),
      ),
    );
  }
  if (filters.notIn.length > 0) {
    const had = !!saved && filters.notIn.every((key) => saved.notIn.includes(key));
    chips.push(
      chip("notin", "categories", "Not in", filters.notIn.map(pathOf).join(" or "), isNew(had)),
    );
  }
  if (filters.addedBy) {
    const had = isNew(saved?.addedBy === filters.addedBy);
    chips.push(
      filters.addedBy === MINE
        ? chip("by", "by", "", "Mine", had)
        : chip(
            "by",
            "by",
            "Added by",
            addedByLabel(filters.addedBy, people.nameOf).replace(/^Added by /, ""),
            had,
          ),
    );
  }
  const source = filters.source.trim();
  if (source) {
    chips.push(
      chip("source", "more", "From", source, isNew(sameWord(saved?.source.trim() ?? "", source))),
    );
  }
  if (filters.photo) chips.push(chip("photo", "more", "", "Has a photo", isNew(!!saved?.photo)));
  if (filters.nutrition) {
    chips.push(chip("nutrition", "more", "", "Has nutrition", isNew(!!saved?.nutrition)));
  }
  // Only the recipes one import brought in or changed (U33): set by "See your recipes".
  if (filters.importRun) {
    chips.push(
      chip(
        "import",
        "more",
        "Imported",
        importRunLabel(filters.importRun),
        isNew(saved?.importRun === filters.importRun),
      ),
    );
  }
  return chips;
}

/** The filters with one chip taken away. */
export function removeChip(filters: RecipeFilters, key: string): RecipeFilters {
  const [kind, ...rest] = key.split(":");
  const word = rest.join(":");
  switch (kind) {
    case "time":
      return { ...filters, maxMinutes: null };
    case "rating":
      return { ...filters, rating: "" };
    case "made":
      return { ...filters, made: "" };
    case "serves":
      return { ...filters, minServings: null };
    case "with":
      return { ...filters, with: filters.with.filter((w) => !sameWord(w, word)) };
    case "without":
      return { ...filters, without: filters.without.filter((w) => !sameWord(w, word)) };
    case "also":
      return { ...filters, alsoIn: [], anyCategory: false };
    case "notin":
      return { ...filters, notIn: [] };
    case "source":
      return { ...filters, source: "" };
    case "photo":
      return { ...filters, photo: false };
    case "nutrition":
      return { ...filters, nutrition: false };
    case "import":
      return { ...filters, importRun: "" };
    case "by":
      return { ...filters, addedBy: "" };
    default:
      return filters;
  }
}

/**
 * The groups with nothing set, in order; Categories only when there are categories to pick, and
 * Added by only in a family (`shared`).
 */
export function unsetGroups(chips: BarChip[], hasCategories: boolean, shared = false): BarGroup[] {
  return BAR_GROUPS.filter(
    (group) =>
      !chips.some((c) => c.group === group) &&
      (group !== "categories" || hasCategories) &&
      (group !== "by" || shared),
  );
}

/** Whether anything beyond the category is set, so the bar shows on its own. */
export function barFiltersOn(filters: RecipeFilters): boolean {
  return activeFilterCount({ ...filters, category: "" }) > 0;
}

/** "Clear all": every filter goes except the category (the search words aren't filters). */
export function clearBarFilters(filters: RecipeFilters): RecipeFilters {
  return {
    category: filters.category,
    alsoIn: [],
    anyCategory: false,
    notIn: [],
    rating: "",
    maxMinutes: null,
    minServings: null,
    photo: false,
    nutrition: false,
    made: "",
    source: "",
    with: [],
    without: [],
    importRun: "",
    addedBy: "",
  };
}

/** How many lines may go above the line beside Filters, beside the heading (U40). */
export const MAX_LINES_ABOVE = 2;

export interface LineMeasure {
  /** The gap between chips, across. */
  gap: number;
  /** Room on the line beside Filters, between Select and Filters. */
  bottom: number;
  /** Room on each line above it, beside the heading, ending where it ends (0 when there's
   * none). */
  above: number;
  /** The same, reaching on over Filters as far as + Add recipe allows: used only when that saves
   * a line below. */
  aboveWide?: number;
  /** Room on a line below it, the bar's whole width (only when three lines can't hold them). */
  below: number;
  /** Each set chip, in order. */
  set: { key: string; width: number }[];
  /** Each group not set ("Rating ▾"), in order. */
  unset: { group: BarGroup; width: number }[];
  /** "+ Add filter". */
  add: number;
  /** "Clear all" (shown only when something is set). */
  clear: number;
}

export interface LineLayout {
  /** The lines above the line beside Filters, top first. Each item is `set:<key>`,
   * `unset:<group>`, `add` or `clear`. */
  above: string[][];
  /** The line beside Filters. */
  bottom: string[];
  /** Lines below it, top first (rare). */
  below: string[][];
  /** Whether the groups not set are folded into "+ Add filter". */
  folded: boolean;
  /** Whether the lines above reach on over Filters (`aboveWide`). */
  wide: boolean;
}

/**
 * Which line each chip goes on (U40, owner's choices 2026-12-04): what's on, then the groups not
 * set, then Clear all, read top to bottom. The line beside Filters fills first, from the end, and
 * what doesn't fit goes on the lines above it (two at most), so nothing ever folds into
 * "+N more". When three lines can't hold them all, the groups not set fold into "+ Add filter";
 * if what's on still needs more, the lines go on below the line beside Filters.
 */
export function layoutLines(m: LineMeasure): LineLayout {
  const maxAbove = m.above > 0 ? MAX_LINES_ABOVE : 0;
  const wideRoom = Math.max(m.above, m.aboveWide ?? 0);
  const somethingSet = m.set.length > 0;
  const items = (folded: boolean) => [
    ...m.set.map((c) => ({ id: `set:${c.key}`, width: c.width })),
    ...(folded
      ? m.unset.length > 0
        ? [{ id: "add", width: m.add }]
        : []
      : m.unset.map((g) => ({ id: `unset:${g.group}`, width: g.width }))),
    ...(somethingSet ? [{ id: "clear", width: m.clear }] : []),
  ];
  // From the end: the line beside Filters, then each line above it, none wider than `cap`.
  const packUp = (list: { id: string; width: number }[], above: number, cap = Infinity) => {
    let line: string[] = [];
    const lines = [line];
    let used = 0;
    for (const item of [...list].reverse()) {
      const room = Math.min(cap, lines.length === 1 ? m.bottom : above);
      const need = (line.length > 0 ? m.gap : 0) + item.width;
      if (line.length > 0 && used + need > room + 0.5) {
        line = [item.id];
        lines.push(line);
        used = item.width;
      } else {
        line.unshift(item.id);
        used += need;
      }
    }
    return lines;
  };
  const upward = (folded: boolean, above: number, wide: boolean): LineLayout | null => {
    const list = items(folded);
    let lines = packUp(list, above);
    if (lines.length > maxAbove + 1) return null;
    if (lines.length > 1) {
      // Balanced, so no line is left with one chip: the narrowest lines that still need no more
      // of them.
      let low = Math.max(...list.map((item) => item.width));
      let high = Math.max(m.bottom, above);
      while (high - low > 1) {
        const mid = (low + high) / 2;
        if (packUp(list, above, mid).length <= lines.length) high = mid;
        else low = mid;
      }
      lines = packUp(list, above, high);
    }
    return { above: lines.slice(1).reverse(), bottom: lines[0] ?? [], below: [], folded, wide };
  };
  const attempt = (above: number, wide: boolean) =>
    upward(false, above, wide) ?? (m.unset.length > 0 ? upward(true, above, wide) : null);
  const shown =
    attempt(m.above, false) ??
    (maxAbove > 0 && wideRoom > m.above ? attempt(wideRoom, true) : null);
  if (shown) return shown;
  // Rare: more on than three lines hold. Top to bottom: the lines above, the line beside
  // Filters, then lines below as wide as the bar.
  const folded = m.unset.length > 0;
  let line: string[] = [];
  const lines = [line];
  let used = 0;
  for (const item of items(folded)) {
    const at = lines.length - 1;
    const room = at < maxAbove ? wideRoom : at === maxAbove ? m.bottom : m.below;
    const need = (line.length > 0 ? m.gap : 0) + item.width;
    if (line.length > 0 && used + need > room + 0.5) {
      line = [item.id];
      lines.push(line);
      used = item.width;
    } else {
      line.push(item.id);
      used += need;
    }
  }
  return {
    above: lines.slice(0, maxAbove),
    bottom: lines[maxAbove] ?? [],
    below: lines.slice(maxAbove + 1),
    folded,
    wide: maxAbove > 0 && wideRoom > m.above,
  };
}
