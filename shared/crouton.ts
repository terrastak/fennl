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
  str,
  type PaprikaPhoto,
  type PaprikaProblem,
  type PaprikaRecipe,
} from "./paprika";
import { appLines, base64Data, fingerprint, pictureEnding, type AppLine } from "./appFile";
import { webAddress } from "./sharperPhotos";

/**
 * One recipe from a Crouton export (U57): a `.crumb` file's JSON, read into the same shape as a
 * Paprika recipe so it goes through the one library import. Crouton doesn't document its format;
 * what's known is in docs/research/2026-12-08-recipe-app-formats.md (community notes and
 * open-source readers, checked 2026-12-10), so the reader takes what it finds and leaves the rest.
 *
 * Crouton keeps an ingredient's amount and unit apart from its words, so each line is written back
 * as text ("1½ cups flour") and read as typed text is. `senderName` is the name of the computer
 * that exported the file and is never kept. Folders are ids with no names in the file, so they're
 * left out; tags, where a file has them, become categories.
 */

export const CROUTON_IMPORTER = "crouton";

/** Crouton's units, as Fennl writes them (one, then more than one). */
const UNITS: Record<string, [string, string]> = {
  ITEM: ["", ""],
  TEASPOON: ["tsp", "tsp"],
  TABLESPOON: ["Tbsp", "Tbsp"],
  CUP: ["cup", "cups"],
  OUNCE: ["oz", "oz"],
  FLUID_OUNCE: ["fl oz", "fl oz"],
  POUND: ["lb", "lb"],
  GRAMS: ["g", "g"],
  KGS: ["kg", "kg"],
  MILLS: ["ml", "ml"],
  CENTILITER: ["cl", "cl"],
  DECILITER: ["dl", "dl"],
  LITRES: ["liter", "liters"],
  BOTTLE: ["bottle", "bottles"],
  CAN: ["can", "cans"],
  BUNCH: ["bunch", "bunches"],
  PINCH: ["pinch", "pinches"],
  PACKET: ["packet", "packets"],
};

/** Fractions Crouton's decimal amounts are written as (0.333… is ⅓). */
const FRACTIONS: [number, string][] = [
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [3 / 8, "⅜"],
  [1 / 2, "½"],
  [5 / 8, "⅝"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
  [7 / 8, "⅞"],
];

/** An amount as a cook writes it: 1.5 is "1½", 0.333 is "⅓", 2.4 stays "2.4". */
export function amountText(amount: number): string {
  const whole = Math.floor(amount + 1e-9);
  const part = amount - whole;
  if (part < 0.01) return String(whole);
  const fraction = FRACTIONS.find(([value]) => Math.abs(part - value) < 0.01);
  if (fraction) return `${whole > 0 ? whole : ""}${fraction[1]}`;
  return String(Math.round(amount * 100) / 100);
}

function ingredientLine(entry: Record<string, unknown>): AppLine | null {
  const ingredient = entry.ingredient as Record<string, unknown> | undefined;
  const name = oneLine(ingredient?.name);
  const quantity = (entry.quantity ?? {}) as Record<string, unknown>;
  const type = str(quantity.quantityType).toUpperCase();
  if (type === "SECTION") return name ? { text: name, heading: true } : null;
  const amount =
    typeof quantity.amount === "number" && Number.isFinite(quantity.amount) && quantity.amount > 0
      ? quantity.amount
      : null;
  const units = UNITS[type] ?? (type ? [type.toLowerCase(), type.toLowerCase()] : ["", ""]);
  const unit = amount !== null && amount > 1 ? units[1] : units[0];
  const note = oneLine(entry.note);
  const text = [amount !== null ? amountText(amount) : "", unit, name].filter(Boolean).join(" ");
  if (!text) return null;
  return { text: note ? `${text}, ${note}` : text, heading: false };
}

/** A list in Crouton's order (`order`), as it shows it. */
function inOrder(value: unknown): Record<string, unknown>[] {
  return (Array.isArray(value) ? value : [])
    .filter((e): e is Record<string, unknown> => typeof e === "object" && e !== null)
    .map((e, i) => ({ e, i, order: typeof e.order === "number" ? e.order : i }))
    .sort((a, b) => a.order - b.order || a.i - b.i)
    .map(({ e }) => e);
}

/** Minutes as Crouton keeps them (a number), or nothing. */
function minutes(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : null;
}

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

/** The recipe's fingerprint: what it says, each photo by its own, never the computer's name. */
function recipeFingerprint(r: Record<string, unknown>, photos: PaprikaPhoto[]): string {
  const kept = Object.keys(r)
    .filter((key) => !["images", "senderName"].includes(key))
    .sort()
    .map((key) => [key, r[key]]);
  return fingerprint(JSON.stringify([kept, photos.map((p) => p.hash)]));
}

/**
 * Reads one recipe of a Crouton export (its JSON). A recipe needs Crouton's uuid, a name, and
 * ingredients or steps; anything else missing is simply left empty.
 */
export function readCroutonRecipe(
  json: unknown,
  entryName: string | null = null,
): PaprikaRecipe | { problem: PaprikaProblem } {
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return { problem: "not_json" };
  }
  const r = json as Record<string, unknown>;
  const uid = oneLine(r.uuid);
  if (!uid || uid.length > RECIPE_RULES.urlLength) return { problem: "no_id" };
  const title = oneLine(r.name).slice(0, RECIPE_RULES.titleLength);
  if (!title) return { problem: "no_title" };
  const ingredients = appLines(
    inOrder(r.ingredients)
      .map(ingredientLine)
      .filter((line): line is AppLine => line !== null),
    "ingredients",
  );
  const directions = appLines(
    inOrder(r.steps).map((s) => ({ text: plain(s.step), heading: s.isSection === true })),
    "directions",
  );
  if (!ingredients.length && !directions.length) {
    return { problem: "no_ingredients_or_directions" };
  }

  const photos = readPhotos(r);
  const inputs: DraftInput[] = [
    { kind: "app_file", name: entryName ?? `${title}.crumb`, url: null, imageHash: null },
    ...photos.map((p): DraftInput => ({ kind: "image", name: p.name, url: null, imageHash: null })),
  ];
  const value = <T>(v: T, detail: string, confidence: Confidence = "high"): DraftValue<T> => ({
    value: v,
    confidence,
    from: [{ kind: "app_file", input: 0, detail }],
  });

  const fields: DraftFields = { title: value(title, "name") };
  if (ingredients.length) fields.ingredients = value(ingredients, "ingredients");
  if (directions.length) fields.directions = value(directions, "steps");
  const notes = plain(r.notes).slice(0, RECIPE_RULES.notesLength);
  if (notes) fields.notes = value(notes, "notes");

  // `duration` is the whole time in the readers that use it, `cookingDuration` the cooking: but
  // one shorter than the cooking can only be the preparation, so it's read as that.
  const duration = minutes(r.duration);
  const cooking = minutes(r.cookingDuration);
  const none: RecipeTime = { minutes: null, text: null };
  const time = (m: number | null): RecipeTime => (m === null ? none : { minutes: m, text: null });
  if (duration !== null || cooking !== null) {
    const durationIsPrep = duration !== null && cooking !== null && duration < cooking;
    fields.times = value(
      {
        prep: time(durationIsPrep ? duration : null),
        cook: time(cooking),
        total: time(durationIsPrep ? null : duration),
      },
      "duration, cookingDuration",
    );
  }
  const serves = minutes(r.serves);
  if (serves !== null && serves <= 10000) {
    fields.servings = value({ count: serves, yield: null }, "serves");
  }

  const rawUrl = oneLine(r.webLink);
  const sourceUrl =
    /^https?:\/\//i.test(rawUrl) && rawUrl.length <= RECIPE_RULES.urlLength ? rawUrl : null;
  const sourceName = oneLine(r.sourceName).slice(0, RECIPE_RULES.shortTextLength) || null;
  if (sourceUrl || sourceName) {
    const source: RecipeSource = {
      kind: sourceUrl ? "website" : "other",
      name: sourceName,
      url: sourceUrl,
      author: null,
      page: null,
    };
    fields.source = value(source, "webLink, sourceName");
  }

  const nutrition = readPaprikaNutrition(r.neutritionalInfo ?? r.nutritionalInfo);
  if (nutrition) fields.nutrition = value(nutrition, "neutritionalInfo");

  const categories = (Array.isArray(r.tags) ? r.tags : [])
    .map((tag) =>
      oneLine(typeof tag === "object" && tag !== null ? (tag as { name?: unknown }).name : tag),
    )
    .map((name) => name.slice(0, RECIPE_RULES.categoryNameLength))
    .filter(Boolean)
    .filter((name, i, all) => all.findIndex((n) => n.toLowerCase() === name.toLowerCase()) === i);

  const hash = recipeFingerprint(r, photos);
  const draft: RecipeDraft = splitDraftLines({
    version: DRAFT_VERSION,
    source: "crouton",
    externalId: uid,
    externalHash: hash,
    inputs,
    fields,
    lineConfidence: {
      ingredients: ingredients.length ? ingredients.map(() => "high") : null,
      directions: directions.length ? directions.map(() => "high") : null,
    },
    categories: categories.length ? value(categories, "tags") : null,
    photos: photos.map((_, i) => ({ input: i + 1, role: "photo" })),
    warnings: [],
    producer: { importer: CROUTON_IMPORTER, model: null },
  });
  return {
    app: "crouton",
    uid,
    hash,
    draft,
    rating: null,
    categories: categories.map((name) => [name]),
    createdAt: null,
    photos,
    imageUrl: null,
    pageUrl: webAddress(sourceUrl ?? ""),
  };
}
