// Cards or a list for the recipe list (U43, owner's choices 2026-12-05). Each device remembers
// the one last used; one that hasn't chosen yet starts with the account's default for its size,
// set in Settings › Recipes: one for larger screens, one for phone-sized ones. A new account starts
// with cards on larger screens and the list on phones.

export type ListView = "cards" | "list";

export interface ListViewDefaults {
  /** Larger screens: the computer layout, with the left panel. */
  wide: ListView;
  /** Phone-sized screens. */
  narrow: ListView;
}

export const LIST_VIEW_DEFAULTS: ListViewDefaults = { wide: "cards", narrow: "list" };

export function isListView(value: unknown): value is ListView {
  return value === "cards" || value === "list";
}

export function isListViewDefaults(value: unknown): value is ListViewDefaults {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const v = value as Record<string, unknown>;
  return keys.length === 2 && isListView(v.wide) && isListView(v.narrow);
}

/** The account's defaults from what's stored (JSON, or null until first changed). */
export function parseListViewDefaults(stored: string | null | undefined): ListViewDefaults {
  if (!stored) return LIST_VIEW_DEFAULTS;
  try {
    const value: unknown = JSON.parse(stored);
    return isListViewDefaults(value) ? value : LIST_VIEW_DEFAULTS;
  } catch {
    return LIST_VIEW_DEFAULTS;
  }
}
