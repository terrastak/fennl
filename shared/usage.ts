// Usage (H4, owner's choices 2026-12-09): how much Fennl is used, from totals, never who, for the
// admin console's Records › Usage.

/** Features the app counts each time they're used, with nothing about who or which recipe. */
export const FEATURES = ["search", "quick_search", "cook", "timer", "scale", "print"] as const;
export type Feature = (typeof FEATURES)[number];

export const FEATURE_WORDS: Record<Feature, string> = {
  search: "Search",
  quick_search: "Quick searches",
  cook: "Cook mode",
  timer: "Timers",
  scale: "Scaling",
  print: "Printing",
};

export const USAGE_RULES = {
  /** Most of one feature in one report (the app sends every minute and on leaving). */
  perReport: 200,
  /** Reports a person may send an hour; more are dropped. */
  reportsPerHour: 120,
} as const;

/** What the app sends (POST /api/usage/features). */
export interface FeatureReport {
  counts: Partial<Record<Feature, number>>;
}

export function isFeatureReport(value: unknown): value is FeatureReport {
  if (!value || typeof value !== "object") return false;
  const counts = (value as { counts?: unknown }).counts;
  if (!counts || typeof counts !== "object") return false;
  const entries = Object.entries(counts);
  return (
    entries.length > 0 &&
    entries.every(
      ([feature, n]) =>
        (FEATURES as readonly string[]).includes(feature) &&
        Number.isInteger(n) &&
        (n as number) >= 1 &&
        (n as number) <= USAGE_RULES.perReport,
    )
  );
}

/** How recipes came in, in the page's words (an import's source; none: typed in Fennl). */
export const RECIPE_WAYS = [
  { way: "paprika", words: "From Paprika" },
  { way: "mela", words: "From Mela" },
  { way: "crouton", words: "From Crouton" },
  { way: "website", words: "From web pages" },
  { way: "typed", words: "Typed in Fennl" },
  { way: "photo", words: "From photos and screenshots" },
  { way: "text", words: "Pasted text and files" },
  { way: "pdf", words: "From PDFs" },
] as const;

export function wayOf(source: string | null): string {
  if (!source) return "typed";
  return source === "screenshot" ? "photo" : source;
}

export interface UsagePage {
  days: number;
  people: { today: number; week: number; month: number; accounts: number };
  newAccounts: { count: number; withCode: number };
  /** Of those who signed up 8 to 14 days ago, how many used Fennl in the last 7. */
  comingBack: { signedUp: number; cameBack: number };
  /** People who used Fennl each day, oldest first, from the nightly totals. */
  daily: { day: string; people: number }[];
  recipesAdded: { way: string; count: number }[];
  importsFailed: number;
  ai: { imports: number; costMicroUsd: number };
  features: { feature: Feature; count: number }[];
  plans: { free: number; individual: number; families: number; familyPeople: number };
  totals: { recipes: number; photos: number; storageBytes: number };
  devices: { phone: number; computer: number; tablet: number };
}

/** A device's kind, from its label ("Safari on iPhone", "Chrome on Mac"). */
export function deviceKind(label: string): "phone" | "computer" | "tablet" {
  if (/ipad|tablet/i.test(label)) return "tablet";
  if (/iphone|android|phone/i.test(label)) return "phone";
  return "computer";
}
