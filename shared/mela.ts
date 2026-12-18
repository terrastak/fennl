import {
  DRAFT_VERSION,
  type Confidence,
  type DraftFields,
  type DraftInput,
  type DraftValue,
  type RecipeDraft,
} from "./importDraft";
import { splitDraftLines } from "./runTogether";
import { RECIPE_RULES, type RecipeSource, type RecipeTime } from "./recipe";
import {
  base64Bytes,
  isBase64,
  oneLine,
  plain,
  readPaprikaNutrition,
  readTime,
  type PaprikaPhoto,
  type PaprikaProblem,
  type PaprikaRecipe,
} from "./paprika";
import {
  appLines,
  base64Data,
  fingerprint,
  markdownHeading,
  markdownNotes,
  markdownWords,
  pictureEnding,
  type AppLine,
} from "./appFile";
import { readYield } from "./webText";
import { webAddress } from "./sharperPhotos";

/**
 * One recipe from a Mela export (U57; Mela documents its format at
 * https://mela.recipes/fileformat/index.html, checked 2026-12-10, and
 * docs/research/2026-12-08-recipe-app-formats.md): a `.melarecipe` file's JSON, read into the same
 * shape as a Paprika recipe so it goes through the one library import.
 *
 * Mela's fields are text, a little of it Markdown: links keep their words, bold and italic marks
 * go, and a "# " line is a heading (a group of ingredients or steps, or a heading in the notes).
 * Mela keeps no hash, so Fennl's own fingerprint of the recipe tells when it changed in Mela.
 * `wantToCook` has nothing to go to in Fennl and is left out. Nothing is fetched or guessed.
 */

export const MELA_IMPORTER = "mela";

/** Seconds from 1970 to 1 January 2001, where Mela's dates count from. */
const APPLE_EPOCH = 978_307_200;

/** A list ("Ingredients, separated by \n"), its "# " lines as headings. */
function listLines(value: unknown): AppLine[] {
  return plain(value)
    .split("\n")
    .map((line): AppLine => {
      const heading = markdownHeading(line);
      return heading === null
        ? { text: markdownWords(line), heading: false }
        : { text: markdownWords(heading), heading: true };
    });
}

/** Text shown as written ("Short description"): Markdown marks gone. */
const words = (value: unknown) => markdownWords(plain(value));

function readPhotos(r: Record<string, unknown>): PaprikaPhoto[] {
  const seen = new Set<string>();
  return (Array.isArray(r.images) ? r.images : [])
    .filter(isBase64)
    .map(base64Data)
    .filter((data) => {
      const hash = fingerprint(data);
      return !seen.has(hash) && seen.add(hash);
    })
    .map((data, i) => ({
      name: `photo-${i + 1}.${pictureEnding(data)}`,
      hash: fingerprint(data),
      bytes: base64Bytes(data),
      data,
    }));
}

/** Mela's date: seconds since 1 January 2001, as an ISO date. */
function readDate(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const date = new Date((APPLE_EPOCH + value) * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * The recipe's fingerprint: its fields as exported, each photo by its own fingerprint, and
 * leaving out what changes without the recipe changing (the heart and "want to cook").
 */
function recipeFingerprint(r: Record<string, unknown>, photos: PaprikaPhoto[]): string {
  const kept = Object.keys(r)
    .filter((key) => !["images", "favorite", "wantToCook"].includes(key))
    .sort()
    .map((key) => [key, r[key]]);
  return fingerprint(JSON.stringify([kept, photos.map((p) => p.hash)]));
}

/**
 * Reads one recipe of a Mela export (its JSON). A recipe needs Mela's id, a title, and
 * ingredients or instructions; anything else missing is simply left empty.
 */
export function readMelaRecipe(
  json: unknown,
  entryName: string | null = null,
): PaprikaRecipe | { problem: PaprikaProblem } {
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return { problem: "not_json" };
  }
  const r = json as Record<string, unknown>;
  const uid = oneLine(r.id);
  if (!uid || uid.length > RECIPE_RULES.urlLength) return { problem: "no_id" };
  const title = oneLine(words(r.title)).slice(0, RECIPE_RULES.titleLength);
  if (!title) return { problem: "no_title" };
  const ingredients = appLines(listLines(r.ingredients), "ingredients");
  const directions = appLines(listLines(r.instructions), "directions");
  if (!ingredients.length && !directions.length) {
    return { problem: "no_ingredients_or_directions" };
  }

  const photos = readPhotos(r);
  const inputs: DraftInput[] = [
    { kind: "app_file", name: entryName ?? `${title}.melarecipe`, url: null, imageHash: null },
    ...photos.map((p): DraftInput => ({ kind: "image", name: p.name, url: null, imageHash: null })),
  ];
  const value = <T>(v: T, detail: string, confidence: Confidence = "high"): DraftValue<T> => ({
    value: v,
    confidence,
    from: [{ kind: "app_file", input: 0, detail }],
  });

  const fields: DraftFields = { title: value(title, "title") };
  const description = words(r.text);
  if (description) fields.description = value(description, "text");
  if (ingredients.length) fields.ingredients = value(ingredients, "ingredients");
  if (directions.length) fields.directions = value(directions, "instructions");
  const notes = markdownNotes(plain(r.notes)).slice(0, RECIPE_RULES.notesLength);
  if (notes) fields.notes = value(notes, "notes");

  const none: RecipeTime = { minutes: null, text: null };
  const prep = readTime(r.prepTime);
  const cook = readTime(r.cookTime);
  const total = readTime(r.totalTime);
  if (prep || cook || total) {
    fields.times = value(
      { prep: prep ?? none, cook: cook ?? none, total: total ?? none },
      "prepTime, cookTime, totalTime",
    );
  }
  const servings = readYield(oneLine(r.yield).slice(0, RECIPE_RULES.shortTextLength));
  if (servings.count !== null || servings.yield !== null) {
    fields.servings = value(servings, "yield");
  }

  // "link" is the recipe's source: a web address, or any words ("Grandma", a book's title).
  const link = oneLine(words(r.link));
  const linkUrl = /^https?:\/\//i.test(link) && link.length <= RECIPE_RULES.urlLength ? link : null;
  const sourceName = linkUrl ? null : link.slice(0, RECIPE_RULES.shortTextLength) || null;
  if (linkUrl || sourceName) {
    const source: RecipeSource = {
      kind: linkUrl ? "website" : "other",
      name: sourceName,
      url: linkUrl,
      author: null,
      page: null,
    };
    fields.source = value(source, "link");
  }

  const nutrition = readPaprikaNutrition(markdownNotes(plain(r.nutrition)));
  if (nutrition) fields.nutrition = value(nutrition, "nutrition");

  // Mela doesn't allow "," in a category's name; each is one plain name.
  const categories = (Array.isArray(r.categories) ? r.categories : [])
    .map((name) => oneLine(name).slice(0, RECIPE_RULES.categoryNameLength))
    .filter(Boolean)
    .filter((name, i, all) => all.findIndex((n) => n.toLowerCase() === name.toLowerCase()) === i);

  const hash = recipeFingerprint(r, photos);
  const draft: RecipeDraft = splitDraftLines({
    version: DRAFT_VERSION,
    source: "mela",
    externalId: uid,
    externalHash: hash,
    inputs,
    fields,
    lineConfidence: {
      ingredients: ingredients.length ? ingredients.map(() => "high") : null,
      directions: directions.length ? directions.map(() => "high") : null,
    },
    categories: categories.length ? value(categories, "categories") : null,
    photos: photos.map((_, i) => ({ input: i + 1, role: "photo" })),
    warnings: [],
    producer: { importer: MELA_IMPORTER, model: null },
  });
  return {
    app: "mela",
    uid,
    hash,
    draft,
    rating: null,
    ...(typeof r.favorite === "boolean" ? { favorite: r.favorite } : {}),
    categories: categories.map((name) => [name]),
    createdAt: readDate(r.date),
    photos,
    imageUrl: null,
    pageUrl: webAddress(linkUrl ?? ""),
  };
}
