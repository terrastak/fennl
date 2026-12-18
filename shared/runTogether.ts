import type { Confidence, RecipeDraft } from "./importDraft";
import { readIngredient } from "./ingredients";
import type { IngredientLine } from "./recipe";

// Ingredient lines run together (owner's request 2026-12-18): a newline lost between two
// ingredients ("1 teaspoon kosher salt 2 large egg yolks"), or a whole list pasted onto one line
// ("butter, softened3/4 c. packed brown sugar1/2 c. granulated sugar"). Found where a complete
// ingredient is followed straight away by another amount and a unit or size, outside brackets.
// An import splits the clear cases by itself (owner's choice 2026-12-18: "Split clear cases"),
// only ever adding line breaks, never changing a word; anything less clear, and every run-together
// line already in a recipe, is offered on the recipe page as one tap. Measured on the owner's
// Paprika library (11,724 lines): the 5 real ones found, nothing else.

const AMOUNT = String.raw`(?:\d+(?:\s\d+/\d+|/\d+|\.\d+)?|[½¼¾⅓⅔⅛⅜⅝⅞])`;
const UNIT = String.raw`(?:cups?|c\.|tablespoons?|tbsps?\.?|tbs\.?|teaspoons?|tsps?\.?|t\.|T|ounces?|oz\.?|pounds?|lbs?\.?|grams?|g|kg|ml|liters?|litres?|cans?|packages?|pkgs?\.?|sticks?|cloves?|pinch(?:es)?|dash(?:es)?|sprigs?|slices?|quarts?|pints?|jars?|envelopes?)`;
const SIZE = String.raw`(?:large|medium|small|whole)`;
const START = new RegExp(String.raw`^\s*${AMOUNT}`, "u");
/** A word, then (with or without a space) an amount and a unit or size, then more words. */
const NEXT = new RegExp(
  String.raw`([\p{L}.]+)(\s*)(${AMOUNT})\s*(${UNIT}|${SIZE})(?=\s+[\p{L}(])`,
  "gu",
);
/** No space at all between a word and an amount, then a name: "sugar2 eggs". */
const TIGHT = new RegExp(String.raw`(\p{L}{3,})()(${AMOUNT})\s*(?=\p{L}{2,})`, "gu");
/** Words after which an amount belongs to the same ingredient ("plus 1 tablespoon"). */
const JOINING =
  /^(and|or|plus|to|about|approx|approximately|reserving|use|used|minus|shy|generous|over|x|of|into|with|each|from|for|in|per|at|than|additional|extra|another|if|then|by)$/i;
const UNIT_WORD = new RegExp(String.raw`^(?:${UNIT})$`, "iu");
const SIZE_WORD = new RegExp(String.raw`^${SIZE}$`, "i");

/** The line with everything inside brackets blanked out, the same length. */
function outsideBrackets(line: string): string {
  let depth = 0;
  let flat = "";
  for (const ch of line) {
    if (ch === "(" || ch === "[") depth += 1;
    flat += depth > 0 ? " ".repeat(ch.length) : ch;
    if ((ch === ")" || ch === "]") && depth > 0) depth -= 1;
  }
  return flat;
}

/** Where the line would be split: the start of each further ingredient. */
function splitPoints(line: string): number[] {
  const flat = outsideBrackets(line);
  if (!START.test(flat)) return [];
  const points: number[] = [];
  const found = [...flat.matchAll(NEXT), ...flat.matchAll(TIGHT)].sort(
    (a, b) => (a.index ?? 0) - (b.index ?? 0),
  );
  for (const m of found) {
    const word = m[1] ?? "";
    const at = (m.index ?? 0) + word.length + (m[2] ?? "").length;
    if (points.includes(at)) continue;
    // The amount must end a name of at least one real word on its own side.
    if (!/\p{L}{3,}/u.test(flat.slice(points.at(-1) ?? 0, at))) continue;
    const bare = word.replace(/\.$/, "");
    if (JOINING.test(bare) || UNIT_WORD.test(bare) || SIZE_WORD.test(bare)) continue;
    points.push(at);
  }
  return points;
}

/** An ingredient that stands on its own: an amount and a name that isn't just a unit or size. */
function complete(part: string): boolean {
  const read = readIngredient(part);
  if (!read.quantity) return false;
  const words = (read.item ?? "").match(/\p{L}+/gu) ?? [];
  return words.some((w) => !UNIT_WORD.test(w) && !SIZE_WORD.test(w) && w.length > 1);
}

export interface RunTogether {
  /** The line's parts, each an ingredient, in order; their words exactly as written. */
  parts: string[];
  /** Every part is a complete ingredient: an import splits it by itself. */
  sure: boolean;
}

/** An ingredient line that looks like several run together, or null. */
export function runTogether(line: string): RunTogether | null {
  const points = splitPoints(line);
  if (points.length === 0) return null;
  const parts = [0, ...points]
    .map((start, i) => line.slice(start, points[i] ?? line.length).trim())
    .filter((part) => part.length > 0);
  if (parts.length < 2) return null;
  return { parts, sure: parts.every(complete) };
}

/**
 * An import's ingredient text with the clear run-together lines split onto lines of their own,
 * and how many lines were split. Nothing else changes.
 */
export function splitRunTogether(text: string): { text: string; split: number } {
  let split = 0;
  const lines = text.split("\n").map((line) => {
    const found = runTogether(line);
    if (!found?.sure) return line;
    split += 1;
    return found.parts.join("\n");
  });
  return { text: lines.join("\n"), split };
}

/**
 * A draft with its clear run-together ingredient lines split (every importer, owner's request
 * 2026-12-18), the first part keeping the line's id (and what the importer said about it), and
 * how many lines were split, kept on the draft for the review screen to say.
 */
export function splitDraftLines(
  draft: RecipeDraft,
  newId: () => string = () => crypto.randomUUID(),
): RecipeDraft {
  const field = draft.fields.ingredients;
  if (!field) return draft;
  const confidence = draft.lineConfidence.ingredients;
  const lines: IngredientLine[] = [];
  const levels: Confidence[] = [];
  let split = 0;
  field.value.forEach((line, i) => {
    const level = confidence?.[i] ?? "high";
    const found = line.heading || line.links || line.linkedRecipeId ? null : runTogether(line.text);
    if (!found?.sure) {
      lines.push(line);
      levels.push(level);
      return;
    }
    split += 1;
    found.parts.forEach((text, n) => {
      lines.push(n === 0 ? { ...line, text, parsed: null } : { id: newId(), text, heading: false });
      levels.push(level);
    });
  });
  if (split === 0) return draft;
  return {
    ...draft,
    fields: { ...draft.fields, ingredients: { ...field, value: lines } },
    lineConfidence: { ...draft.lineConfidence, ingredients: confidence ? levels : null },
    splitLines: (draft.splitLines ?? 0) + split,
  };
}

/**
 * A recipe's ingredient list with one run-together line split (the recipe page's one tap,
 * 2026-12-18): the first part keeps the line's id, links and all; null when the line is no
 * longer run together.
 */
export function splitLineIn(
  lines: readonly IngredientLine[],
  lineId: string,
  newId: () => string = () => crypto.randomUUID(),
): IngredientLine[] | null {
  const at = lines.findIndex((line) => line.id === lineId);
  const line = lines[at];
  const found = line && !line.heading ? runTogether(line.text) : null;
  if (!line || !found) return null;
  const parts = found.parts.map((text, n): IngredientLine =>
    n === 0 ? { ...line, text, parsed: null } : { id: newId(), text, heading: false },
  );
  return [...lines.slice(0, at), ...parts, ...lines.slice(at + 1)];
}
