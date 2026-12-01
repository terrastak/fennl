/**
 * Plan limits on recipes, as people meet them (phase C11; CLAUDE.md, "Tiers" and "Lapsed
 * subscriptions"). The numbers come from plan_limits and limit_override through the household's
 * entitlements, never from here.
 *
 * - Recipes: how many aren't in Trash.
 * - Recipe text: bytes of text in every recipe, Trash included (until deleted for good).
 * - Each recipe's text: a cap that normal recipes never come near.
 *
 * Over a limit, nothing is deleted or hidden, and everything stays editable: only adding is
 * blocked (a new recipe, putting one back from Trash, and later imports and photos) until usage
 * is back under. The server decides; the app shows the same rules so nobody types a recipe that
 * can't be kept.
 */

/** A household's usage and the limits that apply to it. Null limits: no limit. */
export interface Usage {
  /** Recipes not in Trash. */
  recipes: number;
  /** Bytes of recipe text, Trash included. */
  textBytes: number;
  maxRecipes: number | null;
  maxTextBytes: number | null;
  maxRecipeBytes: number | null;
  /** Photos (phase D3). Missing from servers older than D3. */
  photos?: PhotoUsage;
  /** The plan's fingerprint (`planKey`, U32): when it changes, the app fetches its plan again. */
  plan?: string;
}

/** One person's photos in a household (phase D3). */
export interface MemberPhotos {
  userId: string;
  name: string;
  bytes: number;
  count: number;
  /**
   * When this person's photos will be deleted (ms since 1970), during the 90-day grace period
   * after their plan stopped including photos; otherwise null.
   */
  deleteAfter: number | null;
}

/**
 * A household's photos (phase D3): what all its members' photos take up, against the
 * household's quota, and each member's share. Photos never count twice for one person.
 */
export interface PhotoUsage {
  /** Whether the plan includes photos (adding them). */
  enabled: boolean;
  bytes: number;
  count: number;
  maxBytes: number | null;
  maxCount: number | null;
  members: MemberPhotos[];
}

/** The limits that can stop a recipe being added. */
export type AddLimit = "max_recipes" | "max_text_bytes";

/**
 * What stops adding a recipe right now, or null when there's room. `restoring`: putting one back
 * from Trash, which only adds to the count (its text already counts).
 */
export function addBlockedBy(usage: Usage, restoring = false): AddLimit | null {
  if (usage.maxRecipes !== null && usage.recipes >= usage.maxRecipes) return "max_recipes";
  if (!restoring && usage.maxTextBytes !== null && usage.textBytes >= usage.maxTextBytes) {
    return "max_text_bytes";
  }
  return null;
}

/** From this share of a limit, the usage bar shows next to "Add recipe". */
export const NEAR_SHARE = 0.8;

export type UsageLevel = "fine" | "near" | "full" | "over";

/** How close a count is to its limit. */
export function usageLevel(used: number, max: number | null): UsageLevel {
  if (max === null) return "fine";
  if (used > max) return "over";
  if (used >= max) return "full";
  if (used >= max * NEAR_SHARE) return "near";
  return "fine";
}

const ORDER: UsageLevel[] = ["fine", "near", "full", "over"];

/** The closer of the two limits. */
export function overallLevel(usage: Usage): UsageLevel {
  const a = usageLevel(usage.recipes, usage.maxRecipes);
  const b = usageLevel(usage.textBytes, usage.maxTextBytes);
  return ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b;
}

/** Whether a recipe's text is over the per-recipe cap, without being an edit that shrinks it. */
export function tooLarge(bytes: number, before: number, maxRecipeBytes: number | null): boolean {
  return maxRecipeBytes !== null && bytes > maxRecipeBytes && bytes > before;
}

/** How close the household's photos are to the quota: the closer of size and count. */
export function photoLevel(photos: PhotoUsage): UsageLevel {
  const a = usageLevel(photos.bytes, photos.maxBytes);
  const b = usageLevel(photos.count, photos.maxCount);
  return ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b;
}

/**
 * A household's AI imports this month (GET /api/ai/usage): photos, PDFs and pages without recipe
 * data read by the AI. Months are calendar months in UTC. The hidden cost backstop is never sent.
 */
export interface AiImportUsage {
  /** Whether the plan includes AI imports. */
  enabled: boolean;
  /** AI imports this month (the automatic second look doesn't count; "Read again" does). */
  used: number;
  /** ai_imports_per_month; null: no limit. */
  max: number | null;
  /**
   * No more AI imports this month: the plan's number is reached, or the household's hidden cost
   * backstop is (whose amount is never sent).
   */
  usedUp: boolean;
  /** AI imports are paused for everyone for now (Fennl's monthly pause amount is reached). */
  paused: boolean;
  /** When the count starts again (ISO time): midnight UTC on the first of next month. */
  resetsAt: string;
}
