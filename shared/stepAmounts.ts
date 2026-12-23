import { readIngredient, unitNamed, type IngredientAmount } from "./ingredients";
import type { DirectionStep, IngredientLine } from "./recipe";
import type { UnitSystem } from "./scale";
import { ingredientName, numberText, type PlacedStepUse, type StepUse } from "./stepIngredients";

// A step's amounts in its own text (spec.md U70, owner's choices 2026-12-23): "Whisk the flour
// (1½ cups)". This decides where an amount can go and what it says; showing it scaled is
// app/recipes/stepText.ts. The recipe's words never change, and a wrong amount is worse than none:
// whatever has no clear place, or whose amount can't be said in a few words, goes on a line under
// the step instead.

/** How a recipe's steps show the ingredients they use: the account's choice. */
export const STEP_INGREDIENTS = ["off", "under", "text"] as const;
export type StepIngredientsChoice = (typeof STEP_INGREDIENTS)[number];

export const STEP_INGREDIENTS_NAMES: Record<StepIngredientsChoice, string> = {
  off: "Off",
  under: "Under",
  text: "In the text",
};

export const isStepIngredients = (value: unknown): value is StepIngredientsChoice =>
  STEP_INGREDIENTS.includes(value as StepIngredientsChoice);

const words = (list: string) => new Set(list.trim().split(/\s+/u));

/** Words that can follow an ingredient's name without being part of it. */
const NEXT = words(`
  a about according after again against all along alone among and are around as aside at away back
  be because before beside between both but by can cool crosswise cut diced directly down dry
  during each either etc every few first followed for from if in inside into is just last leaving
  lengthwise liberally like more next not of off often on one onto or out over overnight overtop
  per plus reserving rest set should skin skinned so stirring that the then through till to
  together toss two uncovered under until up upright using well when where which while whisking will
  with without
  `);

/** Pieces of an ingredient: the amount goes after them ("bread cubes", "chicken breasts"). */
const PIECES = words(`
  bits breast breasts bulb bulbs caps chunks clove cloves crumbs cube cubes fillet fillets florets greens half halves
  leaf leaves link links piece pieces quarters ribbons rib ribs rings rounds seeds shavings slice slices spears sprig
  sprigs stalk stalks stem stems stick sticks strips thigh thighs wedges whites
  `);

const follows = (word: string) => NEXT.has(word) || /^\d|[a-z]{2}ly$/u.test(word);

/**
 * Where an amount goes in a step: `after` the ingredient's name, or after the piece it names
 * ("bread cubes"). Null when the name runs on into something else ("the strawberry buttercream",
 * "the vinegar-cornstarch slurry"), where the amount would be put on the wrong thing.
 */
export function amountPlace(step: string, after: number, line: string, word = ""): number | null {
  const first = placeAt(step, after, line);
  if (first !== null || !word) return first;
  // "For the chicken: melt the butter … brown the chicken": where the step names it again.
  const named = word.replace(/[.*+?^${}()|[\]\\/]/gu, "\\$&");
  const again = new RegExp(`(?:[,;:.]|\\b(?:${BEFORE}))\\s+${named}(?!\\p{L})`, "giu");
  again.lastIndex = after;
  for (let m = again.exec(step); m; m = again.exec(step)) {
    const at = placeAt(step, m.index + m[0].length, line);
    if (at !== null) return at;
  }
  return null;
}

/** What a name comes right after when it's the ingredient itself ("butter", not "peanut butter"). */
const BEFORE =
  "the|and|or|with|of|add|beat|brown|combine|cook|cut|drain|melt|mix|place|pour|put|rinse|season|slice|sprinkle|stir|toss|whisk";

/** "For the chicken and sauce: …", "Apples: …": the step's own heading. */
const STEP_HEADING = /^[^.:;,\d]{0,60}:/u;

function placeAt(step: string, after: number, line: string): number | null {
  if (after <= (STEP_HEADING.exec(step)?.[0].length ?? 0)) return null;
  const own = new Set(line.toLowerCase().match(/\p{L}+/gu) ?? []);
  let at = after;
  for (let skipped = 0; skipped < 2; skipped++) {
    const rest = step.slice(at);
    // Part of a longer word, or a name before a colon.
    if (/^(?:[\p{L}\p{N}/:'’-]|\s*:)/u.test(rest)) return null;
    const next = /^\s+([\p{L}\p{N}]+)/u.exec(rest);
    const word = next?.[1]?.toLowerCase();
    if (!next || !word || follows(word)) return at;
    if (skipped > 0 || !(PIECES.has(word) || own.has(word))) return null;
    at += next[0].length;
  }
  return null;
}

const SIZE = "(?:extra[- ]large|jumbo|large|medium|small)";
const SIZES = new RegExp(`^\\s+${SIZE}(?:[- ](?:to|or)[- ]${SIZE})?\\b`, "iu");
const PINCH =
  /^\s*((?:(?:an?|one)\s+)?(?:(?:big|small|large|generous|good|healthy)\s+)?(?:pinch|dash|handful|splash|drizzle|knob|squeeze)(?:es|s)?)\s+(?:of\s+)?\p{L}/iu;

const METRIC = new Set(["milliliter", "centiliter", "deciliter", "liter"]);
const METRIC_WEIGHT = new Set(["milligram", "gram", "kilogram"]);

/**
 * A line's amount in a few words, as written, to go after `named` (the step's words for it):
 * "1½ cups", "3 large", "2 cloves", "1 14-ounce can". "" when the line gives none ("salt to
 * taste"); null when it can't be said in brackets after the name (an amount for two things, or one
 * that comes after the name: "juice of 1 lemon").
 */
export function amountWords(line: string, named: string, units: UnitSystem): string | null {
  const found = amountOf(line, named, units);
  if (!found?.amount) return found ? found.words.toLowerCase() : null;
  // Read on their own, the words must mean the same amount, so they scale as the line does.
  const { amount, words } = found;
  const read = readIngredient(`${words}${STAND_IN}`).amounts.find((a) => a.role === "main");
  const same =
    read?.low === amount.low &&
    read.high === amount.high &&
    (read.unit === amount.unit || !amount.unit);
  return same ? words : null;
}

/** A name for an amount to be read and shown with: "2" on its own isn't read as an amount. */
export const STAND_IN = " eggs";

function amountOf(
  line: string,
  named: string,
  units: UnitSystem,
): { words: string; amount?: IngredientAmount } | null {
  const read = readIngredient(line);
  const main = read.amounts.find((a) => a.role === "main");
  if (!main) return { words: PINCH.exec(line)?.[1] ?? "" };
  const name = ingredientName(line);
  // "1 tbsp each salt and pepper", "1 cup diced carrots and celery": an amount for both.
  if (/\b(?:and|each)\b|&|\+/iu.test(name.replace(/\bhalf[\s-]+(?:and|&|n)[\s-]+half\b/iu, ""))) {
    return null;
  }
  // "4 eggs, plus 4 yolks", "1 tsp zest plus 2 tsp juice": more than the main amount.
  const more = (at: number) => /(?:\bplus|\band|&|\+)\s*$/iu.test(line.slice(0, at));
  if (read.amounts.some((a) => a.role === "other" && more(a.start))) return null;
  // "Juice of 1 lemon"; but "Butter, 2 tbsp" is 2 tbsp.
  if (!main.unit && /\p{L}/u.test(line.slice(0, main.start))) return null;
  // The line's own metric (or US) amount is its conversion, as on the ingredient list.
  if (units !== "written" && main.unit) {
    const inSystem = (unit: string | null) => {
      const kind = unit ? unitNamed(unit)?.kind : undefined;
      if (!unit || (kind !== "volume" && kind !== "weight")) return false;
      return (METRIC.has(unit) || METRIC_WEIGHT.has(unit)) === (units === "metric");
    };
    const other = read.amounts.find((a) => a.role === "alternate" && inSystem(a.unit));
    const counts = unitNamed(main.unit)?.kind === "count";
    if (other && !counts && !inSystem(main.unit)) {
      return { words: line.slice(other.start, other.end), amount: other };
    }
  }
  const written = line.slice(main.start, main.end);
  if (main.unit) {
    // "1 (14-ounce) can", "1 8-ounce block": the size sits between the number and its unit.
    if (/\p{L}/u.test(written)) return { words: written, amount: main };
    const size = read.amounts.find((a) => a.role === "size" && a.start >= main.end);
    const unit = size ? /^[)\]]?[\s-]*(\p{L}+)/u.exec(line.slice(size.end)) : null;
    if (!size || !unit || /\p{L}/u.test(line.slice(main.end, size.start))) return null;
    return {
      words: `${written} ${line.slice(size.start, size.end)} ${unit[1]}`,
      amount: main,
    };
  }
  const sized = SIZES.exec(line.slice(main.end))?.[0] ?? "";
  // "2 garlic cloves" where the step says "garlic": "2 cloves".
  const stem = (word: string) => word.toLowerCase().replace(/(?:ies|es|s|y)$/u, "");
  const said = new Set((named.match(/\p{L}+/gu) ?? []).map(stem));
  const head = (name.split(/\s+or\s+/iu)[0] ?? name).match(/\p{L}+/gu)?.at(-1);
  const missing = head && !said.has(stem(head)) && PIECES.has(head.toLowerCase());
  // "Four chicken breasts", "½ a red onion": the number.
  const number = /\p{L}/u.test(written)
    ? main.high === null
      ? numberText(main.low)
      : `${numberText(main.low)} to ${numberText(main.high)}`
    : written;
  return { words: `${number}${sized}${missing ? ` ${head}` : ""}`, amount: main };
}

/** A step's uses once each line that has gone in whole is no longer said again. */
export interface StepTextUses {
  /** Uses whose amount goes in the text. */
  placed: { use: StepUse; after: number; word: string }[];
  /** Uses with no clear place: said on a line under the step. */
  rest: StepUse[];
}

/**
 * Which uses each step says in its text, by step ID: a whole line only where it first goes in
 * ("Add the shrimp (2 lb)", then just "the shrimp"), and nothing the step's own words already say
 * ("¾ cup of the sugar", "a little of the butter", "the flour mixture").
 */
export function usesInText(
  uses: ReadonlyMap<string, PlacedStepUse[]>,
  directions: readonly DirectionStep[],
  lines: readonly IngredientLine[],
): Map<string, StepTextUses> {
  const measured = new Set(
    lines.filter((l) => amountWords(l.text, "", "written") !== "").map((l) => l.id),
  );
  const said = new Set<string>();
  const out = new Map<string, StepTextUses>();
  for (const step of directions) {
    const found: StepTextUses = { placed: [], rest: [] };
    for (const { use, after, word } of uses.get(step.id) ?? []) {
      if (use.kind === "written" || use.kind === "small" || use.kind === "mixture") continue;
      if (use.kind === "some" || use.kind === "which") {
        found.rest.push(use);
        continue;
      }
      if (!measured.has(use.lineId)) continue;
      if (use.kind === "all") {
        if (said.has(use.lineId)) continue;
        said.add(use.lineId);
      }
      if (after === null) found.rest.push(use);
      else found.placed.push({ use, after, word });
    }
    out.set(step.id, found);
  }
  return out;
}
