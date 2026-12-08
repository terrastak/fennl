import { IMPORT_RULES } from "./importJobs";

// Several photos dropped together (U55 part 2, owner's choice 2026-12-08): one quick, free AI look
// at small copies of them says which belong to the same recipe (a card's front and back, a recipe's
// pages) and which are separate recipes (a stack of cards). Each recipe found is then read as one
// AI import, as photos always were. When the AI isn't sure, Fennl shows its guess, already picked,
// and the person can change it.

export const PHOTO_GROUP_RULES = {
  /** Photos looked at together. */
  photos: 30,
  /** The small copies together, before base64. */
  bytes: 16 * 1024 * 1024,
} as const;

/** POST /api/import/photos/group: the small copies, in the order the person gave them. */
export interface PhotoGroupRequest {
  photos: { image: string; mediaType: "image/jpeg" | "image/png" | "image/webp" }[];
}

/** The photos of each recipe, by their place in the request (from 0); and whether Fennl is sure. */
export interface PhotoGroupResponse {
  groups: number[][];
  sure: boolean;
}

export type PhotoGroupError =
  | "invalid_request"
  | "photos_too_large"
  | "ai_import_not_included"
  | "monthly_limit"
  | "paused"
  | "rate_limited"
  | "ai_unavailable";

export const PHOTO_GROUPS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    recipes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { photos: { type: "array", items: { type: "integer" } } },
        required: ["photos"],
      },
    },
    sure: { type: "boolean" },
  },
  required: ["recipes", "sure"],
} as const;

/**
 * The AI's grouping, checked: photos numbered from 1 in its answer, from 0 here; every photo in
 * exactly one group (one it left out is a recipe of its own, one named twice stays in the first),
 * each group in the photos' own order, the groups in the order of their first photo, and at most
 * as many photos a recipe as a photo import takes (more are split). Null when it's no answer.
 */
export function photoGroups(answer: unknown, count: number): PhotoGroupResponse | null {
  const a = answer as { recipes?: unknown; sure?: unknown } | null;
  if (!a || !Array.isArray(a.recipes) || typeof a.sure !== "boolean") return null;
  const seen = new Set<number>();
  const groups: number[][] = [];
  for (const item of a.recipes) {
    const photos = (item as { photos?: unknown } | null)?.photos;
    if (!Array.isArray(photos)) continue;
    const group = photos
      .filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= count)
      .map((n) => n - 1)
      .filter((i) => !seen.has(i) && (seen.add(i), true))
      .sort((x, y) => x - y);
    for (let at = 0; at < group.length; at += IMPORT_RULES.photoPages) {
      groups.push(group.slice(at, at + IMPORT_RULES.photoPages));
    }
  }
  for (let i = 0; i < count; i++) if (!seen.has(i)) groups.push([i]);
  groups.sort((x, y) => (x[0] ?? 0) - (y[0] ?? 0));
  return { groups, sure: a.sure };
}

/** Every photo one recipe (at most a photo import's pages each): the person's other choices. */
export function oneRecipe(count: number): number[][] {
  const all = Array.from({ length: count }, (_, i) => i);
  const groups: number[][] = [];
  for (let at = 0; at < all.length; at += IMPORT_RULES.photoPages) {
    groups.push(all.slice(at, at + IMPORT_RULES.photoPages));
  }
  return groups;
}

export function eachOwnRecipe(count: number): number[][] {
  return Array.from({ length: count }, (_, i) => [i]);
}
