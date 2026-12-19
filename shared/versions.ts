import type { RecipeContent } from "./recipe";

/**
 * Earlier versions of a recipe (phase E13; the first piece of G2's version history). Importing
 * again from Paprika updates the recipes that changed there; the version each had before is kept,
 * on every plan (owner's choice 2026-10-21), until someone in the household chooses which one to
 * keep: the recipe page says it was updated, with a way to compare and to put the earlier one
 * back.
 */

/** The reasons an app may ask the server to keep versions (POST /api/recipes/versions). */
export const VERSION_REASONS = ["paprika_update"] as const;
/**
 * Why a version was kept: before a Paprika update, or (G2, version history) before any change to
 * the recipe's words reached the account, kept by the server itself as the change arrives.
 */
export type VersionReason = (typeof VERSION_REASONS)[number] | "edit";

/**
 * Version history (G2, owner's choices 2026-12-09). How many each recipe keeps is the plan limit
 * history_versions_kept (U66); older ones go.
 */
export const HISTORY_RULES = {
  /** A recipe this share of the way to the limit counts as near it in the admin console. */
  nearShare: 0.8,
} as const;

/** Not plan limits: what one request handles. */
export const VERSION_RULES = {
  /** Recipes kept in one request (an import keeps them a batch at a time; D1 binds 100 values). */
  recipesPerRequest: 50,
} as const;

/** A recipe as it was: its content, and the importing person's own stars and note on it. */
export interface VersionSnapshot {
  content: RecipeContent;
  opinion: { userId: string; rating: number | null; note: string } | null;
  /** History versions (G2): the categories it was filed under, by id. */
  categories?: string[];
  /** When each field last changed then, in milliseconds (the server's field_times). */
  fieldTimes?: Record<string, number>;
  /** Who last changed each field then (recipe.field_by). */
  fieldBy?: Record<string, string>;
}

export interface RecipeVersion {
  id: string;
  recipeId: string;
  reason: VersionReason;
  /** When it was replaced (ISO). */
  createdAt: string;
  /** Who replaced it, or null when that account is gone. */
  authorUserId: string | null;
  snapshot: VersionSnapshot;
}

/** GET /api/recipes/:id/versions. */
export interface RecipeVersionsResponse {
  versions: RecipeVersion[];
  /**
   * Without version history on the plan (Free, G2 choice 3): only the most recent history
   * version is given (go back one change), with Paprika's waiting ones.
   */
  limited: boolean;
  /**
   * The recipe's oldest versions have started to go (U66: its history reached the plan's
   * history_versions_kept). Absent from servers before U66.
   */
  full?: boolean;
}

/** POST /api/recipes/versions: keep these recipes' current versions before changing them. */
export interface KeepVersionsRequest {
  recipeIds: string[];
  reason: VersionReason;
}

export interface KeepVersionsResponse {
  /** The recipes whose version was kept now, or already had one waiting to be decided. */
  kept: string[];
}

export const isVersionReason = (value: unknown): value is VersionReason =>
  (VERSION_REASONS as readonly unknown[]).includes(value);
