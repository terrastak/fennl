import { CATEGORY_SEPARATOR, type Category } from "./recipe";

// The recipe list's shape (phase C8), shared by the device's copy (app/sync/dbWorker.ts) and the
// server's quick list of a household's recipes (worker/sync/overview.ts): on a device with no
// copy yet, the whole list shows from that while the recipes themselves download (owner's
// request 2026-12-14: the recipe box must appear in under a second).

/** A recipe as the list shows it. */
export interface RecipeSummary {
  id: string;
  title: string;
  ownerUserId: string;
  createdAt: string;
  updatedAt: string;
  /** Total time in minutes, when known. */
  totalMinutes: number | null;
  /** Category paths ("Desserts › Cakes"), sorted. */
  categories: string[];
  /** Who added it, when that's someone else in the household. */
  addedBy: string | null;
  /** The signed-in person's own rating and favorite (phase C8's filter). */
  myRating: number | null;
  favorite: boolean;
  /** The cover: the first gallery photo (phase D2), or null for none. */
  cover: PhotoRef | null;
  /** For the list's filters (phase C13a). Null when the recipe doesn't say. */
  prepMinutes: number | null;
  cookMinutes: number | null;
  /** How many it serves (`servings.count`). */
  servings: number | null;
  /** Where it came from: the site, cookbook or person. */
  sourceName: string | null;
  /** Its web address (U43 part 3: the list's Source links to it), when it has one. */
  sourceUrl?: string | null;
  hasNutrition: boolean;
  /** The latest day anyone in the household made it ("2026-10-03"), or null if never. */
  lastMadeOn: string | null;
  /** The import run that last brought it in or changed it (U33), or null. */
  importRun: string | null;
  /**
   * A new recipe still a draft (U27 part 3): in the person's own list with its Draft tag until
   * Done adds it to the recipe box. Absent for a recipe.
   */
  draft?: true;
}

/** Enough to show a photo: its image, and its size to make room for it. */
export interface PhotoRef {
  hash: string;
  width: number;
  height: number;
}

/**
 * The household's recipes as the list shows them (`GET /api/sync/overview`), for a device whose
 * first download is under way, with the people and categories the left panel needs (whole
 * records, kept in the copy like any fetched).
 */
export interface OverviewResponse {
  members: { userId: string; name: string }[];
  categories: Category[];
  recipes: RecipeSummary[];
}

/** Category paths ("Desserts › Cakes") by category ID, for the categories given (none deleted). */
export function categoryPaths(
  list: Pick<Category, "id" | "parentId" | "name">[],
): Map<string, string> {
  const categories = new Map(list.map((c) => [c.id, c]));
  const paths = new Map<string, string>();
  for (const category of categories.values()) {
    const names: string[] = [];
    let at: Pick<Category, "id" | "parentId" | "name"> | undefined = category;
    // A parent that's missing (or a loop) ends the path there.
    for (let depth = 0; at && depth < 20; depth++) {
      names.unshift(at.name);
      at = at.parentId ? categories.get(at.parentId) : undefined;
    }
    paths.set(category.id, names.join(CATEGORY_SEPARATOR));
  }
  return paths;
}
