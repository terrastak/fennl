import {
  CATEGORY_SEPARATOR,
  RECIPE_CREATE_FIELDS,
  isCategoryName,
  isNoteLinks,
  type NoteLink,
  type PhotoRole,
  isRating,
  recipeIssues,
  RECIPE_RULES,
  type RecipeContent,
  type RecipeImport,
} from "./recipe";
import { isDay, type SyncChange } from "./sync";

/**
 * Fennl's own export file (phase C10): every recipe in the library, with its categories, the
 * household's ratings, notes and "made it" days. It goes in the export .zip as
 * `fennl-recipes.json`, next to a web page per recipe (worker/export/).
 *
 * It's written for keeping and for moving: plain JSON, recipes as they're stored
 * (shared/recipe.ts), categories as paths ("Desserts › Cakes"), people by name. Fennl can read it
 * back (importChanges) into any account.
 */

export const EXPORT_FORMAT = "fennl-export";
/**
 * 2: photos (phase D3). 3: notes as signed entries (U7). 4: the person's drafts (U27). 5: notes'
 * links (U28: a recipe's `noteLinks`, a signed note's `links`) and gaps in lists (`gapBefore`).
 * 6: linked words (U49: a line's `links`, a note link's `words` and `at`).
 */
export const EXPORT_VERSION = 6;

export interface ExportPerson {
  userId: string;
  name: string;
}

export interface ExportOpinion {
  userId: string;
  rating: number | null;
  favorite: boolean;
  /** A person's own note, before notes became entries (versions 1 and 2). */
  note?: string;
}

/** A note added in Fennl, signed and dated (version 3). */
export interface ExportNote {
  /** Who wrote it (one of `people`). */
  userId: string;
  text: string;
  writtenAt: string;
  /** When its words were last changed, if they were. */
  editedAt: string | null;
  /** Its lines linked to recipes (version 5; absent before, and when it has none). */
  links?: NoteLink[] | null;
}

/** A photo on a recipe (version 2). */
export interface ExportPhoto {
  /** SHA-256 of the photo's bytes, which names it in Fennl. */
  hash: string;
  /** Where it is in the .zip ("photos/<hash>.webp"), or null if photos were left out. */
  file: string | null;
  /**
   * "photo": in the recipe's gallery, the first being the cover. "import_original": a card or
   * page the recipe was imported from.
   */
  role: PhotoRole;
  width: number;
  height: number;
}

export interface ExportRecipe extends RecipeContent {
  id: string;
  /** Who added it (one of `people`). */
  ownerUserId: string;
  createdAt: string;
  updatedAt: string;
  copiedFrom: string | null;
  import: RecipeImport | null;
  /** Category paths ("Desserts › Cakes"), sorted. */
  categories: string[];
  /** Each person's rating and favorite, when they gave one. */
  opinions: ExportOpinion[];
  /** Notes added in Fennl, oldest first (version 3; absent before). */
  signedNotes?: ExportNote[];
  /** "Made it" days, newest first. */
  made: { userId: string; madeOn: string }[];
  /** Its photos in order, the gallery first (version 2; absent before). */
  photos?: ExportPhoto[];
}

/**
 * One of the exporting person's drafts (version 4, U27 part 3): changes made in the editor and
 * not yet applied with Done, so nothing they typed is held back. Not read back on import.
 */
export interface ExportDraft {
  /** The recipe it changes (one of `recipes`), or the new recipe's id when `newRecipe`. */
  recipeId: string;
  /** A recipe not added yet. */
  newRecipe: boolean;
  startedAt: string;
  editedAt: string;
  /** The fields changed (a new recipe: all of them), as recipes store them. */
  fields: Partial<RecipeContent>;
  /** The gallery as the draft has it, in order; null when its photos weren't changed. */
  photos: Omit<ExportPhoto, "role">[] | null;
  /** Category paths ("Desserts › Cakes"); null when its categories weren't changed. */
  categories: string[] | null;
}

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  /** The person who exported it. */
  exportedBy: ExportPerson;
  /** The household when it was exported. */
  people: ExportPerson[];
  /** Every category path, including empty ones. */
  categories: string[];
  recipes: ExportRecipe[];
  /** The exporting person's own drafts (version 4; absent before). */
  drafts?: ExportDraft[];
}

/** Reads an export file, or null if it isn't one this version of Fennl understands. */
export function readExportFile(value: unknown): ExportFile | null {
  if (typeof value !== "object" || value === null) return null;
  const file = value as Partial<ExportFile>;
  if (file.format !== EXPORT_FORMAT || typeof file.version !== "number") return null;
  if (file.version > EXPORT_VERSION) return null;
  if (!Array.isArray(file.recipes) || !Array.isArray(file.categories)) return null;
  if (typeof file.exportedBy?.userId !== "string") return null;
  return file as ExportFile;
}

export interface ImportPlan {
  changes: SyncChange[];
  /** Recipes it adds. */
  recipes: number;
  /** Titles of recipes left out because they couldn't be read. */
  skipped: string[];
}

/**
 * The changes that add an export's recipes to the signed-in person's library (phase C10's
 * round trip; Stage E's import reviews them first). Everything gets new IDs, so the same file can
 * go into any account. The exporter's own ratings, notes and "made it" days come along as the
 * importer's; other people's can't be anyone's but theirs, so they stay behind.
 */
export function importChanges(
  file: ExportFile,
  options: { now: number; newId?: () => string },
): ImportPlan {
  const newId = options.newId ?? (() => crypto.randomUUID());
  const changedAt = options.now;
  const changes: SyncChange[] = [];

  // Categories: every path, parents first.
  const categoryIds = new Map<string, string>();
  const category = (path: string): string | null => {
    const key = path.toLocaleLowerCase();
    const known = categoryIds.get(key);
    if (known) return known;
    const names = path.split(CATEGORY_SEPARATOR).map((n) => n.trim());
    const name = names[names.length - 1] ?? "";
    if (!names.every(isCategoryName)) return null;
    const parentId =
      names.length > 1 ? category(names.slice(0, -1).join(CATEGORY_SEPARATOR)) : null;
    if (names.length > 1 && !parentId) return null;
    const id = newId();
    categoryIds.set(key, id);
    changes.push({
      kind: "category",
      id,
      create: {},
      fields: { name, parentId, sortOrder: 0 },
      changedAt,
    });
    return id;
  };
  for (const path of file.categories) if (typeof path === "string") category(path);

  const me = file.exportedBy.userId;
  const skipped: string[] = [];
  let recipes = 0;
  for (const r of file.recipes) {
    // Note links (version 5) may be missing: an earlier file, or none.
    const content = {
      ...Object.fromEntries(RECIPE_CREATE_FIELDS.map((field) => [field, r[field]])),
      noteLinks: r.noteLinks ?? null,
    } as unknown as RecipeContent;
    if (recipeIssues(content, null).length > 0 || typeof r.createdAt !== "string") {
      skipped.push(typeof r.title === "string" && r.title ? r.title : "Untitled");
      continue;
    }
    const recipeId = newId();
    recipes += 1;
    changes.push({
      kind: "recipe",
      id: recipeId,
      create: { createdAt: r.createdAt, import: r.import ?? null },
      fields: content,
      changedAt,
    });
    for (const path of r.categories ?? []) {
      const categoryId = category(path);
      if (categoryId) {
        changes.push({ kind: "recipeCategory", recipeId, categoryId, deleted: false, changedAt });
      }
    }
    const mine = (r.opinions ?? []).find((o) => o.userId === me);
    if (mine && (mine.rating !== null || mine.favorite)) {
      changes.push({
        kind: "opinion",
        recipeId,
        fields: {
          rating: isRating(mine.rating) ? mine.rating : null,
          favorite: Boolean(mine.favorite),
        },
        changedAt,
      });
    }
    // Notes: the exporter's own, with their dates, and an earlier file's note (versions 1 and
    // 2) as one note.
    const notes: { text: unknown; writtenAt?: unknown; links?: unknown }[] = [
      ...(typeof mine?.note === "string" ? [{ text: mine.note }] : []),
      ...(r.signedNotes ?? []).filter((n) => n.userId === me),
    ];
    for (const note of notes) {
      if (typeof note.text !== "string" || !note.text.trim()) continue;
      if (note.text.length > RECIPE_RULES.notesLength) continue;
      changes.push({
        kind: "note",
        id: newId(),
        recipeId,
        text: note.text.trim(),
        ...(typeof note.writtenAt === "string" ? { writtenAt: note.writtenAt } : {}),
        ...(Array.isArray(note.links) && note.links.length > 0 && isNoteLinks(note.links)
          ? { links: note.links }
          : {}),
        changedAt,
      });
    }
    for (const made of r.made ?? []) {
      if (made.userId === me && isDay(made.madeOn)) {
        changes.push({ kind: "made", id: newId(), recipeId, madeOn: made.madeOn, changedAt });
      }
    }
  }
  return { changes, recipes, skipped };
}
