import { RECIPE_FIELDS, type RecipeContent, type RecipeField } from "../../shared/recipe";
import type { SyncChange } from "../../shared/sync";
import type { RecipeVersion } from "../../shared/versions";
import { fieldText, restoreChanges } from "./versions";

// Version history (G2, owner's choices 2026-12-09, mockups "Fennl: Version history"), as plain
// data: the History panel's rows, what each version changed, whether the recipe as it is now was
// restored from one, and the changes that restore a version. Each row is a version, named by
// when it was made and who made it; the first, Now, is the recipe as it is.

/** The parts of a recipe a version can differ in: its fields (notes' links go with the notes). */
export type HistoryPart = Exclude<RecipeField, "noteLinks" | "difficultyText"> | "categories";

const PART_WORDS: Record<HistoryPart, string> = {
  title: "the title",
  description: "the description",
  ingredients: "Ingredients",
  directions: "Directions",
  times: "the times",
  servings: "Serves",
  source: "where it's from",
  notes: "the notes",
  difficulty: "the difficulty",
  nutrition: "Nutrition",
  categories: "the categories",
};

/** A part's name in a list of differences ("Title", "Categories"). */
export const PART_NAMES: Record<HistoryPart, string> = {
  title: "Title",
  description: "About this recipe",
  ingredients: "Ingredients",
  directions: "Directions",
  times: "Times",
  servings: "Serves",
  source: "Where it's from",
  notes: "Notes",
  difficulty: "Difficulty",
  nutrition: "Nutrition",
  categories: "Categories",
};

const FIELD_PARTS = RECIPE_FIELDS.filter(
  (f): f is Exclude<RecipeField, "noteLinks" | "difficultyText"> =>
    f !== "noteLinks" && f !== "difficultyText",
);

const sameIds = (a: string[] | undefined, b: string[] | undefined) =>
  a === undefined || b === undefined || [...a].sort().join() === [...b].sort().join();

/**
 * The parts that differ between two versions of a recipe, as people would see them (a difference
 * only in line ids isn't one). Categories count only when both say what they were.
 */
export function differingParts(
  a: RecipeContent,
  b: RecipeContent,
  aCategories?: string[],
  bCategories?: string[],
): HistoryPart[] {
  const parts: HistoryPart[] = FIELD_PARTS.filter((f) => {
    if (f === "difficulty") {
      return (
        fieldText(a, f) + (a.difficultyText ?? "") !== fieldText(b, f) + (b.difficultyText ?? "")
      );
    }
    return fieldText(a, f) !== fieldText(b, f);
  });
  if (!sameIds(aCategories, bCategories)) parts.push("categories");
  return parts;
}

/** "Ingredients and Directions", "the title, Serves and the categories", "5 parts". */
export function partsText(parts: HistoryPart[]): string {
  if (parts.length > 3) return `${parts.length} parts`;
  const words = parts.map((p) => PART_WORDS[p]);
  if (words.length <= 1) return words[0] ?? "it";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** When a version was made: the latest time any of its fields changed, else when it was kept. */
export function madeAt(version: RecipeVersion): number {
  const times = version.snapshot.fieldTimes ?? {};
  const latest = Math.max(0, ...RECIPE_FIELDS.map((f) => times[f] ?? 0));
  return latest > 0 ? latest : Date.parse(version.createdAt);
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

function dayWord(at: number, now: number): "today" | "yesterday" | null {
  const day = new Date(at);
  if (sameDay(day, new Date(now))) return "today";
  if (sameDay(day, new Date(now - 86_400_000))) return "yesterday";
  return null;
}

const dateText = (at: number, now: number) =>
  new Date(at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
  });

const clockText = (at: number) =>
  new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** A row's time: "Today, 6:12 PM", "Yesterday, 6:12 PM", "Dec 2, 9:40 AM", "Dec 2, 2025". */
export function whenText(at: number, now: number): string {
  const word = dayWord(at, now);
  if (word) return `${word === "today" ? "Today" : "Yesterday"}, ${clockText(at)}`;
  const year = new Date(at).getFullYear() !== new Date(now).getFullYear();
  return year ? dateText(at, now) : `${dateText(at, now)}, ${clockText(at)}`;
}

/** A time in a sentence: "today at 5:20 AM", "yesterday at 6:12 PM", "Dec 2 at 9:40 AM". */
export function atText(at: number, now: number): string {
  return `${dayWord(at, now) ?? dateText(at, now)} at ${clockText(at)}`;
}

/** A day in a sentence: "today", "yesterday", "on Dec 9". */
export function dayText(at: number, now: number): string {
  return dayWord(at, now) ?? `on ${dateText(at, now)}`;
}

export interface HistoryRow {
  version: RecipeVersion;
  /** "Dec 2, 9:40 AM". */
  when: string;
  /** "Sarah changed Ingredients and Directions". */
  what: string;
  /** "You", "Sarah", or null when not known. */
  who: string | null;
}

/**
 * The versions as the panel lists them, newest first. Each says what it changed from the one
 * before it; the oldest kept says who added the recipe, when it's the recipe as it was made
 * (never once older versions have gone, `trimmed`, U66).
 */
export function historyRows(
  versions: RecipeVersion[],
  recipe: { createdAt: string; ownerUserId: string; import: { source: string } | null },
  nameOf: (userId: string) => string | null,
  now: number,
  trimmed = false,
): HistoryRow[] {
  const newestFirst = [...versions].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  return newestFirst.map((version, i) => {
    const older = newestFirst[i + 1];
    const at = madeAt(version);
    const by = version.snapshot.fieldBy ?? {};
    const times = version.snapshot.fieldTimes ?? {};
    let who: string | null;
    let what: string;
    if (older) {
      const parts = differingParts(
        version.snapshot.content,
        older.snapshot.content,
        version.snapshot.categories,
        older.snapshot.categories,
      );
      // Whoever changed the most recently changed of those parts.
      const fields = parts.filter(
        (p): p is Exclude<HistoryPart, "categories"> => p !== "categories",
      );
      const latest = [...fields].sort((a, b) => (times[b] ?? 0) - (times[a] ?? 0))[0];
      who = latest && by[latest] ? nameOf(by[latest]) : null;
      what =
        parts.length > 0
          ? `${who ?? "Someone"} changed ${partsText(parts)}`
          : `${who ?? "Someone"} changed it`;
    } else if (
      !trimmed &&
      (Math.abs(at - Date.parse(recipe.createdAt)) < 60_000 || !version.snapshot.fieldTimes)
    ) {
      who = nameOf(by.title ?? recipe.ownerUserId);
      what = `${who ?? "Someone"} ${recipe.import ? "imported it" : "added it"}`;
    } else {
      const latest = [...RECIPE_FIELDS].sort((a, b) => (times[b] ?? 0) - (times[a] ?? 0))[0];
      who = latest && by[latest] ? nameOf(by[latest]) : null;
      what = who ? `${who} changed it` : "An earlier version";
    }
    return { version, when: whenText(at, now), what, who };
  });
}

/**
 * Whether the recipe as it is was restored from an earlier version (owner's choice 2026-12-09):
 * the newest version it's exactly the same as, past the most recent, with when it was restored
 * (when the version it replaced was kept). Null when it wasn't.
 */
export function restoredFrom(
  rows: HistoryRow[],
  now: RecipeContent,
  nowCategories: string[] | undefined,
): { row: HistoryRow; at: number } | null {
  const newest = rows[0];
  if (!newest) return null;
  for (const row of rows.slice(1)) {
    const parts = differingParts(
      now,
      row.version.snapshot.content,
      nowCategories,
      row.version.snapshot.categories,
    );
    if (parts.length === 0) return { row, at: Date.parse(newest.version.createdAt) };
  }
  return null;
}

/** "The version from Dec 2, restored today". */
export function restoredText(restored: { row: HistoryRow; at: number }, now: number): string {
  const from = dateText(madeAt(restored.row.version), now);
  return `The version from ${from}, restored ${dayText(restored.at, now)}`;
}

/** One line of a list compared with now: the same, only now, or only in this version. */
export interface LineDiff {
  text: string;
  kind: "same" | "now" | "then";
}

/** Two lists of lines compared (the longest run they share kept in place), now's lines first. */
export function diffLines(now: string[], then: string[]): LineDiff[] {
  const n = now.length;
  const m = then.length;
  // best[i * (m + 1) + j]: the longest run now[i..] and then[j..] share.
  const best = new Array<number>((n + 1) * (m + 1)).fill(0);
  const at = (i: number, j: number) => best[i * (m + 1) + j] ?? 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      best[i * (m + 1) + j] =
        now[i] === then[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const out: LineDiff[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    const a = now[i];
    const b = then[j];
    if (a !== undefined && b !== undefined && a === b) {
      out.push({ text: a, kind: "same" });
      i++;
      j++;
    } else if (a !== undefined && (b === undefined || at(i + 1, j) >= at(i, j + 1))) {
      out.push({ text: a, kind: "now" });
      i++;
    } else if (b !== undefined) {
      out.push({ text: b, kind: "then" });
      j++;
    }
  }
  return out;
}

/**
 * The changes that restore a version: its words (restoreChanges, the notes' links with the
 * notes) and its categories, those that still exist; nothing for parts already the same.
 */
export function restoreVersionChanges(
  recipeId: string,
  now: RecipeContent,
  nowCategories: string[],
  version: RecipeVersion,
  existing: (categoryId: string) => boolean,
  me: string,
  at: number,
): SyncChange[] {
  const changes = restoreChanges(
    recipeId,
    now,
    { ...version, snapshot: { ...version.snapshot, opinion: null } },
    null,
    me,
    at,
  );
  const target = version.snapshot.categories;
  if (target) {
    const wanted = new Set(target.filter(existing));
    const have = new Set(nowCategories);
    for (const id of wanted) {
      if (!have.has(id))
        changes.push({
          kind: "recipeCategory",
          recipeId,
          categoryId: id,
          deleted: false,
          changedAt: at,
        });
    }
    for (const id of have) {
      if (!wanted.has(id))
        changes.push({
          kind: "recipeCategory",
          recipeId,
          categoryId: id,
          deleted: true,
          changedAt: at,
        });
    }
  }
  return changes;
}
