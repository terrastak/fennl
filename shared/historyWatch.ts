import { HISTORY_RULES } from "./versions";

// Version history near its limit (U66, owner's request 2026-12-18): measured each night with the
// database's size, so Records › Problems can say how many recipes are at or near the plan's
// history_versions_kept, when the next ones are likely to get there at the pace of the last 90
// days, and who they belong to, so the owner can write to them before they need it. People are
// never told the number.

/** How far back the pace is measured. */
export const HISTORY_PACE_DAYS = 90;

/** One recipe's history, as the nightly measure finds it. */
export interface HistoryCount {
  ownerId: string;
  /** Edit versions kept now. */
  count: number;
  /** Of those, kept in the last HISTORY_PACE_DAYS days. */
  recent: number;
  /** Its oldest versions have started to go (recipe.history_trimmed_at). */
  trimmed: boolean;
  /** The owner's plan's history_versions_kept; null: no limit. */
  limit: number | null;
}

/** A person with recipes at or near the limit, or likely to reach it within a year. */
export interface HistoryPerson {
  userId: string;
  /** Recipes whose history is full. */
  full: number;
  /** Recipes at least HISTORY_RULES.nearShare of the way there, not full. */
  near: number;
  /** When the next of their recipes is likely to fill (a day, "2027-02-01"); null: not this year. */
  soonest: string | null;
}

export interface HistoryWatch {
  full: number;
  near: number;
  /** Recipes likely to fill within 30 and 365 days, at their recent pace. */
  within30: number;
  within365: number;
  /** When the next recipe is likely to fill; null: none this year. */
  soonest: string | null;
  /** The people, those with full recipes first, then by soonest; at most 50. */
  people: HistoryPerson[];
}

const DAY = 24 * 60 * 60 * 1000;
const dayText = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Days until a recipe's history fills at its recent pace; 0 when full; null when not this year. */
export function daysToFull(recipe: HistoryCount): number | null {
  if (recipe.limit === null) return null;
  if (recipe.trimmed || recipe.count >= recipe.limit) return 0;
  const perDay = recipe.recent / HISTORY_PACE_DAYS;
  if (perDay <= 0) return null;
  const days = Math.ceil((recipe.limit - recipe.count) / perDay);
  return days <= 365 ? days : null;
}

export function historyWatch(recipes: HistoryCount[], now: number): HistoryWatch {
  const people = new Map<string, HistoryPerson & { soonestDays: number | null }>();
  const watch: HistoryWatch = {
    full: 0,
    near: 0,
    within30: 0,
    within365: 0,
    soonest: null,
    people: [],
  };
  let soonestDays: number | null = null;
  for (const recipe of recipes) {
    if (recipe.limit === null) continue;
    const days = daysToFull(recipe);
    const full = days === 0;
    const near = !full && recipe.count >= recipe.limit * HISTORY_RULES.nearShare;
    if (full) watch.full += 1;
    if (near) watch.near += 1;
    if (days !== null && days > 0) {
      if (days <= 30) watch.within30 += 1;
      watch.within365 += 1;
      if (soonestDays === null || days < soonestDays) soonestDays = days;
    }
    if (!full && !near && days === null) continue;
    const person = people.get(recipe.ownerId) ?? {
      userId: recipe.ownerId,
      full: 0,
      near: 0,
      soonest: null,
      soonestDays: null,
    };
    if (full) person.full += 1;
    if (near) person.near += 1;
    if (days !== null && days > 0 && (person.soonestDays === null || days < person.soonestDays)) {
      person.soonestDays = days;
    }
    people.set(recipe.ownerId, person);
  }
  watch.soonest = soonestDays === null ? null : dayText(now + soonestDays * DAY);
  watch.people = [...people.values()]
    .sort(
      (a, b) =>
        Number(b.full > 0) - Number(a.full > 0) ||
        (a.soonestDays ?? Infinity) - (b.soonestDays ?? Infinity) ||
        b.full - a.full ||
        b.near - a.near,
    )
    .slice(0, 50)
    .map(({ soonestDays: days, ...person }) => ({
      ...person,
      soonest: days === null ? null : dayText(now + days * DAY),
    }));
  return watch;
}
