import type { IngredientAmount } from "./ingredients";
import type { RecipeScale } from "./scale";
import { isWordLinks } from "./wordLinks";

/**
 * What a recipe is (phase C1). The plain-English description is docs/design/recipe-model.md;
 * this file is the same thing as types and validation rules, shared by the app and the Worker.
 *
 * Shape in short:
 * - A recipe is one record. Its ingredient and direction lists live inside it, and every line
 *   has its own ID, so links, cook mode and (later) line-by-line merging can refer to it.
 * - People edit ingredients and directions as one text box each; shared/recipeLines.ts turns the
 *   text into lines and back, keeping IDs stable across edits.
 * - What belongs to one person (rating, favorite) is a RecipeOpinion, one per person per recipe.
 *   "Made it" dates are RecipeMade rows, shared by the household. Notes added in Fennl are
 *   RecipeNote rows, each signed and dated by whoever wrote it (U7).
 * - Photos and categories are their own records, linked to the recipe (see the types below).
 *
 * Dates are ISO strings. IDs are UUIDs made by the client (CLAUDE.md, "Data model rules").
 */

/**
 * The version of this shape. The sync protocol carries it, so the server can refuse an app
 * that's too old (CLAUDE.md, "Data model rules"). Raise it when the shape changes.
 */
export const RECIPE_SCHEMA_VERSION = 3;

// ---------------------------------------------------------------------------------------------
// Ingredients and directions
// ---------------------------------------------------------------------------------------------

/**
 * How the ingredient reader (phase E2) understood a line. The text stays the master copy; this
 * is used only for scaling and converting, and is cleared whenever the text changes (it's read
 * again). E2 may add fields; it won't remove these.
 */
export interface ParsedIngredient {
  /** "1-2 cups": low 1, high 2. "a pinch": null. */
  quantity: { low: number; high: number | null } | null;
  /** As a standard unit name ("cup", "tablespoon", "gram"), or null ("2 eggs"). */
  unit: string | null;
  /** "flour". */
  item: string | null;
  /** "sifted", "(or more)". */
  note: string | null;
  /**
   * Every amount on the line, with where it's written (phase E2, shared/ingredients.ts), so
   * scaling changes numbers in place: the main amount, the same amount another way ("(190 g)"),
   * a package size ("1 (14-ounce) can"), and any other. Absent from anything read before E2.
   */
  amounts?: IngredientAmount[];
}

/** One line of the ingredient list. */
export interface IngredientLine {
  /** Stable across edits while the line is recognisably the same (shared/recipeLines.ts). */
  id: string;
  /** As written ("1 ½ cups (190 g) flour, sifted"), with pasted bullets cleaned off. */
  text: string;
  /** A section heading ("For the crust:") rather than an ingredient. */
  heading: boolean;
  /** The heading setting was chosen with the heading button, not worked out from the text. */
  headingByHand?: boolean;
  /** A linked sub-recipe ("1 cup BBQ sauce" → the BBQ sauce recipe): the whole line, before U49. */
  linkedRecipeId?: string | null;
  /** Words in the line linked to recipes (U49, shared/wordLinks.ts); absent for none. */
  links?: WordLink[];
  /** Null until the ingredient reader has read it, and after the text changes. */
  parsed?: ParsedIngredient | null;
  /**
   * A blank line was typed before it (U28: several in a row are kept as one), so the list shows a
   * little space there. Absent: no gap. Only the recipe editor makes gaps; imports never do.
   */
  gapBefore?: true;
}

/** One step of the directions. Timers and the ingredients a step uses are worked out on display. */
export interface DirectionStep {
  id: string;
  text: string;
  heading: boolean;
  headingByHand?: boolean;
  /**
   * A recipe to make for this step ("Make the herb butter." → the Herb Butter recipe; U27, owner's
   * choice 2026-11-21). Absent from steps written before U27.
   */
  linkedRecipeId?: string | null;
  /** Words in the step linked to recipes (U49), as IngredientLine.links. */
  links?: WordLink[];
  /** A blank line was typed before it (U28), as IngredientLine.gapBefore. */
  gapBefore?: true;
}

/**
 * A line of a note linked to a recipe (U28, owner's choices 2026-11-29): "Serve with the gravy." →
 * the Gravy recipe. A note stays plain text (its words are the master copy); its links are kept
 * beside it, each matched to its line by the line's words (shared/noteLines.ts), so an app that
 * only knows the text keeps them while it leaves those lines alone.
 */
export interface NoteLink {
  /** The linked line's words, trimmed. */
  text: string;
  /** The recipe it links to. */
  recipeId: string;
  /** Which of the lines with exactly these words (0 the first); absent for the first. */
  n?: number;
  /**
   * Only these words of the line are linked (U49); absent: the whole line, as before U49. A line
   * can then hold several links.
   */
  words?: string;
  /** Which time these words appear in the line (from 0); absent for the first. */
  at?: number;
}

/**
 * Words in a line of the ingredients or directions linked to a recipe (U49, owner's choices
 * 2026-12-07): "warm tortillas" in "Serve with warm tortillas." → Homemade Corn Tortillas. Matched
 * to the line's words, the `n`-th time they appear (from 0; absent for the first), as a note's
 * links are (shared/wordLinks.ts).
 */
export interface WordLink {
  words: string;
  recipeId: string;
  n?: number;
}

// ---------------------------------------------------------------------------------------------
// The other parts of a recipe
// ---------------------------------------------------------------------------------------------

/** A time as minutes (for sorting and "under 30 minutes"), plus words when that isn't enough. */
export interface RecipeTime {
  minutes: number | null;
  /** "plus overnight rest", or the original wording when it couldn't be read as minutes. */
  text: string | null;
}

export interface RecipeTimes {
  prep: RecipeTime;
  cook: RecipeTime;
  total: RecipeTime;
}

/** Kept apart: the number drives scaling, the words say what you get. */
export interface RecipeServings {
  /** 8. For "8-12", the low end. Null when there's no sensible number ("1/2 cup"). */
  count: number | null;
  /** "2 loaves", "about 24 cookies", or the original wording ("Serves 8 to 10"). */
  yield: string | null;
}

export const SOURCE_KINDS = ["website", "cookbook", "person", "other"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export interface RecipeSource {
  kind: SourceKind | null;
  /** Site name, cookbook title, or the person ("Aunt June", shown handwritten). */
  name: string | null;
  url: string | null;
  /** The cookbook's author, or the recipe's author on a website. */
  author: string | null;
  /** Cookbook page. */
  page: string | null;
}

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** Per-serving nutrition: each value in a fixed unit. */
export const NUTRIENTS = {
  calories: "kcal",
  fat: "g",
  saturatedFat: "g",
  carbohydrates: "g",
  fiber: "g",
  sugar: "g",
  protein: "g",
  sodium: "mg",
  cholesterol: "mg",
} as const;
export type Nutrient = keyof typeof NUTRIENTS;

export const NUTRITION_SOURCES = ["manual", "paprika", "website", "ai"] as const;
export type NutritionSource = (typeof NUTRITION_SOURCES)[number];

export interface RecipeNutrition {
  /** Amounts per serving, in the unit NUTRIENTS gives. Missing means not known. */
  perServing: Partial<Record<Nutrient, number>>;
  /** The original wording (Paprika keeps nutrition as free text). Shown when it says more. */
  text: string | null;
  /** Where the values came from. */
  source: NutritionSource;
}

export const IMPORT_SOURCES = [
  "paprika",
  "website",
  "photo",
  "screenshot",
  "pdf",
  "text",
  /** Another recipe app's library file (U57): Mela's and Crouton's, read as Paprika's is. */
  "mela",
  "crouton",
] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];

/** Where an imported recipe came from, so a re-import updates instead of duplicating. */
export interface RecipeImport {
  source: ImportSource;
  /** The import_job row (phase E1). */
  importJobId: string | null;
  /** The source's own ID: Paprika's uid (Mela's id, Crouton's uuid), a page's address. */
  externalId: string | null;
  /**
   * Paprika's hash, which changes when the recipe is edited there (for Mela and Crouton, which
   * have none, Fennl's own fingerprint of the recipe as the app exported it).
   */
  externalHash: string | null;
  importedAt: string;
  /**
   * The source's own ids of the photos brought in (Paprika's photo hashes, phase E13), so
   * importing again adds only photos not brought in before: one the person removed stays removed.
   */
  photos?: string[];
  /**
   * The import run that last brought it in, updated it or put it back from Trash: when that run
   * started (U33, a Paprika import, so "See your recipes" can show just that import's recipes).
   */
  run?: string;
}

// ---------------------------------------------------------------------------------------------
// The recipe record
// ---------------------------------------------------------------------------------------------

/**
 * What a person edits. Each field is one unit for "last change wins" (CLAUDE.md, "Data model
 * rules"): two devices changing different fields both keep their change; the same field, the
 * later change wins. Ingredients and directions are one unit each for now; every line has an ID
 * so line-by-line merging can come later without changing the data.
 */
export interface RecipeContent {
  title: string;
  /** The headnote ("Grandma's Sunday rolls, doubled for holidays"). */
  description: string;
  ingredients: IngredientLine[];
  directions: DirectionStep[];
  times: RecipeTimes;
  servings: RecipeServings;
  source: RecipeSource;
  /** Notes that came with the recipe. Notes added in Fennl are RecipeNote entries (U7). */
  notes: string;
  /**
   * The notes' lines linked to recipes (U28), or null when none. Absent from recipes saved before
   * U28, and from what older apps send: read as null.
   */
  noteLinks?: NoteLink[] | null;
  difficulty: Difficulty | null;
  /** Free-text difficulty from an import that isn't easy/medium/hard. */
  difficultyText: string | null;
  nutrition: RecipeNutrition | null;
}

/** The fields "last change wins" applies to, one by one. */
export const RECIPE_FIELDS = [
  "title",
  "description",
  "ingredients",
  "directions",
  "times",
  "servings",
  "source",
  "notes",
  "difficulty",
  "difficultyText",
  "nutrition",
  "noteLinks",
] as const satisfies readonly (keyof RecipeContent)[];
export type RecipeField = (typeof RECIPE_FIELDS)[number];

/**
 * The fields that are the recipe's text: what the text limits count (recipeBytes, and the
 * server's recipe.text_bytes). Note links (U28) aren't text: their words are the notes' own.
 */
export const RECIPE_TEXT_FIELDS = RECIPE_FIELDS.filter(
  (field): field is Exclude<RecipeField, "noteLinks"> => field !== "noteLinks",
);
export type RecipeTextField = (typeof RECIPE_TEXT_FIELDS)[number];

/**
 * The fields a new recipe must set (shared/sync.ts). Note links (U28) may be left out, so apps from
 * before them, and export files from before them, can still create recipes.
 */
export const RECIPE_CREATE_FIELDS: readonly RecipeField[] = RECIPE_TEXT_FIELDS;

/** Columns every synced record has (CLAUDE.md, "Data model rules"). Set by the server. */
export interface SyncColumns {
  updatedAt: string;
  /** Set when deleted (Trash); never removed, so other devices learn about it. */
  deletedAt: string | null;
  /** Assigned by the server on every accepted change; clients pull "after N". */
  serverSeq: number;
}

export interface Recipe extends RecipeContent, SyncColumns {
  id: string;
  /** The person who created it. Never changes, even when a partner edits it. */
  ownerUserId: string;
  updatedByUserId: string;
  /** For an import, when it was first created in the original app (Paprika's "created"). */
  createdAt: string;
  /** A copy kept after a household split: the recipe it was copied from. */
  copiedFrom: string | null;
  import: RecipeImport | null;
  /**
   * How the household shows it (phase F1): scaled, with lines held at their amount. Null, or
   * absent from records made before F1, when shown as written. Not part of the recipe's text.
   */
  scale?: RecipeScale | null;
  /**
   * Deleted for good (phase C9): its content is wiped, and devices drop it. Absent from records
   * made before C9.
   */
  expungedAt?: string | null;
  /**
   * Who last changed each field (U27 part 3), so Done on a draft can name a partner who changed
   * the same part meanwhile. Absent for fields last changed before it was kept.
   */
  fieldBy?: Partial<Record<RecipeField, string>>;
}

/** Days a recipe stays in Trash before it's deleted for good (CLAUDE.md, "Data model rules"). */
export const TRASH_DAYS = 30;

/**
 * One person's opinion of a recipe. Stored per person, shown to the whole household when it has
 * something in it: "★★★★ Brian · ★★★ Sarah", "Brian's favorite", and signed notes.
 */
export interface RecipeOpinion extends SyncColumns {
  recipeId: string;
  userId: string;
  /** 1 to 5 stars, or null for not rated. */
  rating: number | null;
  favorite: boolean;
  /**
   * Their own note, from before notes were entries (U6). Kept, but no longer shown or written:
   * the migration to RecipeNote entries (U7) carried every one over.
   */
  note: string;
}

/** "Made it": from the end of cook mode or the button on the recipe page. Shared by the household. */
export interface RecipeMade extends SyncColumns {
  id: string;
  recipeId: string;
  /** Who made it: "Last made Oct 3 by Sarah". */
  userId: string;
  /** The day, in the person's own calendar ("2026-10-03"). */
  madeOn: string;
}

/**
 * A note added to a recipe in Fennl (U7, owner's choices 2026-10-27): one entry, signed and dated
 * by whoever wrote it, shown in the recipe's Notes after the notes that came with the recipe.
 * Only its writer can change or remove it.
 */
export interface RecipeNote extends SyncColumns {
  id: string;
  recipeId: string;
  /** Who wrote it. */
  userId: string;
  text: string;
  /** When it was added. */
  writtenAt: string;
  /** When its words last changed after that, or null if they never have. */
  editedAt: string | null;
  /** Its lines linked to recipes (U28), or null; absent from notes saved before. */
  links?: NoteLink[] | null;
}

/**
 * A category, owned by one person and merged by name in the household view (CLAUDE.md, "Recipe
 * ownership in households"). Nested through parentId: "Desserts › Cakes". Diet labels are
 * categories under "Diet" ("Diet › Gluten-free"); imports add them automatically.
 */
export interface Category extends SyncColumns {
  id: string;
  ownerUserId: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
}

/** The parent category diet labels go under. */
export const DIET_CATEGORY = "Diet";

/** Between levels of a category path, in what people see ("Desserts › Cakes"). */
export const CATEGORY_SEPARATOR = " › ";

export interface RecipeCategory extends SyncColumns {
  recipeId: string;
  /** Always one of the recipe owner's categories. */
  categoryId: string;
  /** Who last added or took out the link (U27 part 3); absent for links changed before. */
  updatedByUserId?: string;
}

/** "photo": in the gallery. "import_original": a card or page kept from an import, out of it. */
export const PHOTO_ROLES = ["photo", "import_original"] as const;
export type PhotoRole = (typeof PHOTO_ROLES)[number];

/**
 * A photo on a recipe (phase D2; the image itself is stored by content hash, phase D1). The first
 * gallery photo by sortOrder is the cover, so "make this the cover" moves it to the front (one
 * order, nothing for two people to set differently at once). The photo, like the image, belongs
 * to the recipe's owner, whoever added it (decided 2026-10-09).
 */
export interface RecipePhoto extends SyncColumns {
  id: string;
  recipeId: string;
  imageHash: string;
  role: PhotoRole;
  /** Size as stored, so pages can make room for it before it arrives. */
  width: number;
  height: number;
  sortOrder: number;
  /** Who added it ("Added by Sarah"). */
  addedByUserId: string;
  /**
   * When it was taken (phase D4), by the camera's clock read as UTC, in milliseconds; null when
   * the photo didn't say. Absent from photos added before D4.
   */
  takenAt?: number | null;
  /**
   * Who put it where it is (phase D4): "fennl" when Fennl arranged the recipe's photos, "person"
   * once someone moved it. A gallery with any photo moved by a person keeps its order: Fennl
   * never rearranges it. Absent or null: added, not arranged.
   */
  arrangedBy?: PhotoArranger | null;
  /** Who last added, moved or removed it (U27 part 3); absent for photos changed before. */
  updatedByUserId?: string;
}

export const PHOTO_ARRANGERS = ["fennl", "person"] as const;
export type PhotoArranger = (typeof PHOTO_ARRANGERS)[number];

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

/**
 * Format rules: they stop broken or absurd data, not normal use. They are not plan limits; the
 * per-recipe size limit is the max_recipe_bytes plan limit, passed in by the caller (CLAUDE.md:
 * never hard-code plan limits).
 */
export const RECIPE_RULES = {
  titleLength: 200,
  descriptionLength: 5000,
  lineLength: 2000,
  linesPerList: 500,
  notesLength: 20000,
  shortTextLength: 500,
  urlLength: 2000,
  /** A month, in minutes. */
  maxMinutes: 60 * 24 * 31,
  maxServings: 10000,
  categoryNameLength: 100,
} as const;

export type RecipeProblem =
  "missing" | "too_long" | "too_many" | "invalid" | "duplicate_id" | "too_large";

export interface RecipeIssue {
  /** Where: "title", "ingredients.3.text", "times.prep.minutes". */
  path: string;
  problem: RecipeProblem;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

const utf8 = new TextEncoder();

/**
 * Bytes one field takes as stored: text as it is, lists and groups as JSON, nothing for null.
 * The server's recipe.text_bytes column counts the same way (phase C11).
 */
export function fieldBytes(value: unknown): number {
  if (value === null || value === undefined) return 0;
  return utf8.encode(typeof value === "string" ? value : JSON.stringify(value)).length;
}

/**
 * Bytes a recipe's text takes, the way the text limits count it: its text fields as stored (note
 * links aren't counted: they're small, and their words are the notes').
 */
export function recipeBytes(content: RecipeContent): number {
  return RECIPE_TEXT_FIELDS.reduce((total, field) => total + fieldBytes(content[field]), 0);
}

type Check = (path: string, problem: RecipeProblem) => void;

function text(value: unknown, path: string, max: number, issue: Check, required = false) {
  if (typeof value !== "string") return issue(path, "invalid");
  if (required && !value.trim()) return issue(path, "missing");
  if (value.length > max) issue(path, "too_long");
}

function optionalText(value: unknown, path: string, max: number, issue: Check) {
  if (value !== null) text(value, path, max, issue);
}

function number(value: unknown, path: string, min: number, max: number, issue: Check) {
  if (value === null) return;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    issue(path, "invalid");
  }
}

function lines(value: unknown, path: string, issue: Check, isIngredients: boolean) {
  if (!Array.isArray(value)) return issue(path, "invalid");
  if (value.length > RECIPE_RULES.linesPerList) issue(path, "too_many");
  const seen = new Set<string>();
  value.forEach((line: unknown, i) => {
    const at = `${path}.${i}`;
    if (typeof line !== "object" || line === null) return issue(at, "invalid");
    const l = line as Record<string, unknown>;
    if (!isId(l.id)) issue(`${at}.id`, "invalid");
    else if (seen.has(l.id)) issue(`${at}.id`, "duplicate_id");
    else seen.add(l.id);
    text(l.text, `${at}.text`, RECIPE_RULES.lineLength, issue, true);
    if (typeof l.heading !== "boolean") issue(`${at}.heading`, "invalid");
    if (l.headingByHand !== undefined && typeof l.headingByHand !== "boolean") {
      issue(`${at}.headingByHand`, "invalid");
    }
    if (l.linkedRecipeId != null && !isId(l.linkedRecipeId)) {
      issue(`${at}.linkedRecipeId`, "invalid");
    }
    if (l.gapBefore !== undefined && l.gapBefore !== true) issue(`${at}.gapBefore`, "invalid");
    if (!isWordLinks(l.links, isId, RECIPE_RULES.lineLength)) issue(`${at}.links`, "invalid");
    if (isIngredients) {
      if (l.parsed != null && typeof l.parsed !== "object") issue(`${at}.parsed`, "invalid");
    }
  });
}

function url(value: unknown, path: string, issue: Check) {
  if (value === null) return;
  if (typeof value !== "string" || value.length > RECIPE_RULES.urlLength) {
    return issue(path, "invalid");
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") issue(path, "invalid");
  } catch {
    issue(path, "invalid");
  }
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

/**
 * Checks a recipe's content. `maxBytes` is the household's max_recipe_bytes limit (null: no
 * limit). Returns every problem found, so an editor can show them all at once.
 */
export function recipeIssues(input: unknown, maxBytes: number | null): RecipeIssue[] {
  const issues: RecipeIssue[] = [];
  const issue: Check = (path, problem) => {
    issues.push({ path, problem });
  };
  if (typeof input !== "object" || input === null) return [{ path: "", problem: "invalid" }];
  const r = input as Record<string, unknown>;

  text(r.title, "title", RECIPE_RULES.titleLength, issue, true);
  text(r.description, "description", RECIPE_RULES.descriptionLength, issue);
  lines(r.ingredients, "ingredients", issue, true);
  lines(r.directions, "directions", issue, false);
  text(r.notes, "notes", RECIPE_RULES.notesLength, issue);
  if (!isNoteLinks(r.noteLinks)) issue("noteLinks", "invalid");

  const times = r.times as Record<string, Record<string, unknown> | undefined> | undefined;
  if (typeof times !== "object" || times === null) issue("times", "invalid");
  else {
    for (const which of ["prep", "cook", "total"] as const) {
      const t = times[which];
      if (typeof t !== "object" || t === null) {
        issue(`times.${which}`, "invalid");
        continue;
      }
      number(t.minutes, `times.${which}.minutes`, 0, RECIPE_RULES.maxMinutes, issue);
      optionalText(t.text, `times.${which}.text`, RECIPE_RULES.shortTextLength, issue);
    }
  }

  const servings = r.servings as Record<string, unknown> | undefined;
  if (typeof servings !== "object" || servings === null) issue("servings", "invalid");
  else {
    number(servings.count, "servings.count", 0, RECIPE_RULES.maxServings, issue);
    if (servings.count === 0) issue("servings.count", "invalid");
    optionalText(servings.yield, "servings.yield", RECIPE_RULES.shortTextLength, issue);
  }

  const source = r.source as Record<string, unknown> | undefined;
  if (typeof source !== "object" || source === null) issue("source", "invalid");
  else {
    if (source.kind !== null && !oneOf(source.kind, SOURCE_KINDS)) issue("source.kind", "invalid");
    for (const key of ["name", "author", "page"] as const) {
      optionalText(source[key], `source.${key}`, RECIPE_RULES.shortTextLength, issue);
    }
    url(source.url, "source.url", issue);
  }

  if (r.difficulty !== null && !oneOf(r.difficulty, DIFFICULTIES)) issue("difficulty", "invalid");
  optionalText(r.difficultyText, "difficultyText", RECIPE_RULES.shortTextLength, issue);

  if (r.nutrition !== null) {
    const n = r.nutrition as Record<string, unknown> | undefined;
    if (typeof n !== "object" || n === null) issue("nutrition", "invalid");
    else {
      if (!oneOf(n.source, NUTRITION_SOURCES)) issue("nutrition.source", "invalid");
      optionalText(n.text, "nutrition.text", RECIPE_RULES.notesLength, issue);
      const values = n.perServing as Record<string, unknown> | undefined;
      if (typeof values !== "object" || values === null) issue("nutrition.perServing", "invalid");
      else {
        for (const [key, value] of Object.entries(values)) {
          if (!(key in NUTRIENTS)) issue(`nutrition.perServing.${key}`, "invalid");
          else number(value, `nutrition.perServing.${key}`, 0, 1e6, issue);
        }
      }
    }
  }

  if (
    issues.length === 0 &&
    maxBytes !== null &&
    recipeBytes(r as unknown as RecipeContent) > maxBytes
  ) {
    issue("", "too_large");
  }
  return issues;
}

/** A person's rating: whole stars from 1 to 5, or null. */
export function isRating(value: unknown): value is number | null {
  return (
    value === null || (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 5)
  );
}

/** A category name: not empty, not too long, and without the path separator. */
export function isCategoryName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= RECIPE_RULES.categoryNameLength &&
    !value.includes("›")
  );
}

/** An empty recipe, for a new one. IDs for lines come from shared/recipeLines.ts. */
export function emptyRecipeContent(): RecipeContent {
  const noTime = (): RecipeTime => ({ minutes: null, text: null });
  return {
    title: "",
    description: "",
    ingredients: [],
    directions: [],
    times: { prep: noTime(), cook: noTime(), total: noTime() },
    servings: { count: null, yield: null },
    source: { kind: null, name: null, url: null, author: null, page: null },
    notes: "",
    noteLinks: null,
    difficulty: null,
    difficultyText: null,
    nutrition: null,
  };
}

/**
 * Whether a value is a note's links (U28): none (null or absent), or links each with its line's
 * words and a recipe id (and since U49 perhaps the linked words within the line), the lines' words
 * together within a note's length.
 */
const NOTE_LINK_KEYS = new Set(["text", "recipeId", "n", "words", "at"]);

export function isNoteLinks(value: unknown): value is NoteLink[] | null | undefined {
  if (value === null || value === undefined) return true;
  if (!Array.isArray(value) || value.length > RECIPE_RULES.linesPerList) return false;
  let total = 0;
  for (const link of value as unknown[]) {
    if (typeof link !== "object" || link === null || Array.isArray(link)) return false;
    const l = link as Record<string, unknown>;
    if (!Object.keys(l).every((key) => NOTE_LINK_KEYS.has(key))) return false;
    // A note's line may be as long as the note itself.
    if (typeof l.text !== "string" || !l.text.trim() || l.text.length > RECIPE_RULES.notesLength) {
      return false;
    }
    total += l.text.length;
    if (!isId(l.recipeId)) return false;
    if (
      l.n !== undefined &&
      !(
        Number.isInteger(l.n) &&
        (l.n as number) >= 0 &&
        (l.n as number) <= RECIPE_RULES.linesPerList
      )
    ) {
      return false;
    }
    if (l.words !== undefined) {
      if (typeof l.words !== "string" || !l.words.trim() || !l.text.includes(l.words)) return false;
    }
    if (
      l.at !== undefined &&
      !(
        l.words !== undefined &&
        Number.isInteger(l.at) &&
        (l.at as number) >= 1 &&
        (l.at as number) <= l.text.length
      )
    ) {
      return false;
    }
  }
  return total <= RECIPE_RULES.notesLength;
}
