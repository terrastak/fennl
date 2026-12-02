// Settings is one page with its own list (U37, owner's choices 2026-12-02): each part at its own
// address, fitting one laptop screen. The left panel has no Account item; old addresses still
// lead to the right part.

export type SettingsPart = "appearance" | "recipes" | "account" | "plan" | "devices" | "export";

export interface PartInfo {
  key: SettingsPart;
  title: string;
}

/** The list, in order; a gap (a line) before `account` and `export`. */
export const SETTINGS_PARTS: PartInfo[] = [
  { key: "appearance", title: "Appearance" },
  { key: "recipes", title: "Recipes" },
  { key: "account", title: "Account" },
  { key: "plan", title: "Plan and usage" },
  { key: "devices", title: "Devices" },
  { key: "export", title: "Export your data" },
];

/** Parts with a line before them in the list. */
export const GAP_BEFORE: ReadonlySet<SettingsPart> = new Set(["account", "export"]);

export const SETTINGS_PATH = "/settings";

export const partPath = (part: SettingsPart): string => `${SETTINGS_PATH}/${part}`;

/** The part an address names: `/settings/plan` is "plan"; `/settings` itself is null. */
export function partOf(path: string): SettingsPart | null {
  const match = /^\/settings\/([a-z]+)$/.exec(path);
  const key = match?.[1];
  return SETTINGS_PARTS.find((p) => p.key === key)?.key ?? null;
}

/**
 * Where an old address goes now (U37), or null when it's already right:
 * `/account` (a photo email's `?email=` kept) and `/account#usage` open Plan and usage;
 * `/settings#email` opens Account (with its change box), `/settings#recipes` Recipes.
 */
export function movedTo(path: string, search: string, hash: string): string | null {
  if (path === "/account") return `${partPath("plan")}${search}`;
  if (path !== SETTINGS_PATH) return null;
  if (hash === "#email") return `${partPath("account")}${search}#email`;
  if (hash === "#recipes") return `${partPath("recipes")}${search}`;
  if (hash === "#usage") return `${partPath("plan")}${search}`;
  return null;
}
