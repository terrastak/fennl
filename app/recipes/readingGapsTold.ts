import type { IngredientLine } from "../../shared/recipe";
import { gapKey, type GapRecord } from "../../shared/readingRecord";
import type { SyncChange } from "../../shared/sync";

// The record of what Fennl can't read (U28): which wordings this device told today, and the lists
// in a save. Pure, for reportReadingGaps.ts.

/** The lists of one recipe, as saved. */
export interface RecipeLists {
  ingredients?: readonly Pick<IngredientLine, "text" | "heading">[] | undefined;
  directions?: readonly Pick<IngredientLine, "text" | "heading">[] | undefined;
}

/** What this device told today, kept in its storage. */
export interface Told {
  day: string;
  told: string[];
}

/** At most this many wordings are remembered a day (a sanity cap). */
const TOLD_MAX = 5_000;

/**
 * The records not told yet today (the remembered list starts again each day), at most `limit`,
 * and what to remember afterwards.
 */
export function untoldToday(
  records: readonly GapRecord[],
  stored: Told | null,
  day: string,
  limit = Infinity,
): { send: GapRecord[]; next: Told } {
  const told = new Set(stored?.day === day ? stored.told : []);
  const send: GapRecord[] = [];
  for (const r of records) {
    if (send.length >= limit) break;
    const key = gapKey(r);
    if (told.has(key)) continue;
    told.add(key);
    send.push(r);
  }
  return { send, next: { day, told: [...told].slice(-TOLD_MAX) } };
}

/** The lists in sync changes: a new recipe's, and an update's when they changed. */
export function listsOf(changes: readonly SyncChange[]): RecipeLists[] {
  return changes.flatMap((c) =>
    c.kind === "recipe" && (c.fields.ingredients || c.fields.directions)
      ? [{ ingredients: c.fields.ingredients, directions: c.fields.directions }]
      : [],
  );
}
