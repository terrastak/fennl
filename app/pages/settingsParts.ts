// Settings is one page with its own list (U37, owner's choices 2026-12-02): each part at its own
// address, fitting one laptop screen. The left panel has no Account item.

export type SettingsPart =
  "appearance" | "recipes" | "account" | "plan" | "family" | "devices" | "export";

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
  // Only for those who can use it (G1, owner's choice 2026-12-09): see showsFamilyTab.
  { key: "family", title: "Family" },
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
