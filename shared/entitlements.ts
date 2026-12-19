/**
 * What a household is allowed to do (CLAUDE.md, "Entitlements model"). The server computes this;
 * the app only displays it. Never trust these values when they come from a client.
 *
 * Field names follow CLAUDE.md. A limit of `null` means "no limit".
 */
export const TIERS = ["free", "individual", "household"] as const;
export type Tier = (typeof TIERS)[number];
export type PaidTier = Exclude<Tier, "free">;

/**
 * Limits that live in the plan_limits table (per tier) and limit_override (per household), so
 * they can be changed without a deploy. Values are counts or bytes; null means unlimited.
 */
export const LIMIT_KEYS = [
  "max_recipes",
  "max_text_bytes",
  "max_recipe_bytes",
  "max_devices",
  /** People in a household: 4 on the Family plan, 1 otherwise (G1; owner's choice 2026-12-02). */
  "max_members",
  "image_quota_bytes",
  "image_quota_count",
  "image_max_file_bytes",
  "image_uploads_per_minute",
  "image_uploads_per_day",
  /**
   * Bytes of photos each person may upload a minute (U30, 250 MB on Premium, decided 2026-12-01),
   * beside the count a minute: a fast import never reaches it; a runaway script is held to it.
   */
  "image_upload_bytes_per_minute",
  "max_photos_per_recipe",
  /**
   * Imports that don't call the AI (web pages with recipe data, Paprika files) per person per
   * day. 0 turns them off for the tier (the Chrome extension then says Premium is required).
   */
  "structured_imports_per_day",
  /**
   * Imports read by the AI per household per calendar month (phase E7; 300 on Premium, decided
   * 2026-10-12). The automatic second look by a stronger model doesn't count; "Read again" does.
   * 0 turns AI import off for the tier (import_ai_enabled).
   */
  "ai_imports_per_month",
  /**
   * A hidden backstop: the estimated AI cost per household per calendar month, in US cents ($15
   * on Premium, decided 2026-10-12). Nobody is expected to reach it; it stops runaway costs.
   */
  "ai_cost_cents_per_month",
  /**
   * Earlier versions kept for each recipe (U66; 50 on every plan, owner's choice 2026-12-18): the
   * oldest goes once there are more. Never named to people; the admin console watches who nears it.
   */
  "history_versions_kept",
] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];
export type Limits = Record<LimitKey, number | null>;

export function isLimitKey(value: unknown): value is LimitKey {
  return typeof value === "string" && (LIMIT_KEYS as readonly string[]).includes(value);
}

/**
 * Where the household's tier comes from: a paid plan, a code, or Premium an admin gave without a
 * code ("Extend Premium" in the admin console, U15).
 */
export type EntitlementSource = "free" | "subscription" | "promo_code" | "admin_grant";

export interface Entitlements extends Limits {
  tier: Tier;
  source: EntitlementSource;
  /** A paid plan in its trial period (lower image quotas). */
  trialing: boolean;
  /** A payment failed and is being retried. Nothing is taken away meanwhile. */
  past_due: boolean;
  /** When the current tier ends, if it's known to end (Premium from a code, or a cancelled plan). */
  ends_at: string | null;
  images_enabled: boolean;
  offline_enabled: boolean;
  history_enabled: boolean;
  import_structured_enabled: boolean;
  import_ai_enabled: boolean;
}

/**
 * A short fingerprint of a plan (U32): sent with every sync answer (`Usage.plan`), so the app
 * fetches its plan again as soon as it changes (Premium given or ended), not only when it starts.
 */
export function planKey(plan: Entitlements): string {
  const fields = Object.keys(plan)
    .sort()
    .map((key) => [key, plan[key as keyof Entitlements]]);
  const text = JSON.stringify(fields);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
