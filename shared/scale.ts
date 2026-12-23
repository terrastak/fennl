import {
  amountsWithin,
  APPROX,
  PACE_MEASURES,
  readIngredient,
  unitNamed,
  UNITS,
  type IngredientAmount,
  type Unit,
} from "./ingredients";
import { factorText, storedPan, type Pan } from "./pans";
import type { RecipeServings } from "./recipe";

/**
 * Scaling and converting a recipe for reading (phase F1; spec.md F1). The recipe as written is
 * never changed: these functions only work out what to show, line by line, with every piece
 * Fennl changed marked so the page can highlight it.
 *
 * - The ingredients' amounts scale, and so do the amounts with a measuring unit in the method
 *   ("Stir in 1/2 cup of the sugar"); times, temperatures, pan sizes and plain counts never do
 *   (owner's choices 2026-10-23).
 * - A weight in brackets after an amount is one of two things (owner's choice 2026-10-23):
 *   after a container word ("1 bag (16 oz)") it's the size of one package, so it stays and says
 *   "each" ("2 bags (16 oz each)"), with the total when the count isn't whole; after a measuring
 *   unit ("1 cup (240 g)") it's the same amount another way, so it scales with it. One Fennl
 *   can't place either way is left as written and marked.
 * - Amounts are written the friendly way: 8 tablespoons as 1/2 cup, 3 teaspoons as 1 tablespoon.
 * - US or metric: volumes and weights convert within their own kind only, never weight to
 *   volume (that needs each ingredient's density). In metric, spoons stay spoons.
 */

export const UNIT_SYSTEMS = ["written", "us", "metric"] as const;
export type UnitSystem = (typeof UNIT_SYSTEMS)[number];
export const isUnitSystem = (v: unknown): v is UnitSystem =>
  (UNIT_SYSTEMS as readonly unknown[]).includes(v);

/** How a recipe is scaled: shared by the household, kept with the recipe (owner's choice). */
export interface RecipeScale {
  /** 2 doubles it, 0.5 halves it. */
  factor: number;
  /** Ingredient lines kept at their written amount, by line id. */
  held: string[];
  /** Scaled for another pan (phase F2): the recipe's pan, as read or corrected, and the person's. */
  pans?: { recipe: Pan; yours: Pan };
}

export const SCALE_RULES = {
  /** The smallest and largest factor. */
  minFactor: 1 / 16,
  maxFactor: 100,
  /** Lines one recipe may hold fixed. */
  maxHeld: 500,
} as const;

/** A scale as stored, checked: null when it isn't one. */
export function recipeScale(value: unknown): RecipeScale | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as { factor?: unknown; held?: unknown };
  if (typeof v.factor !== "number" || !Number.isFinite(v.factor)) return null;
  if (v.factor < SCALE_RULES.minFactor || v.factor > SCALE_RULES.maxFactor) return null;
  if (!Array.isArray(v.held) || v.held.length > SCALE_RULES.maxHeld) return null;
  if (!v.held.every((id) => typeof id === "string" && id.length > 0 && id.length <= 64)) {
    return null;
  }
  const scale: RecipeScale = { factor: v.factor, held: v.held as string[] };
  const pans = (value as { pans?: unknown }).pans;
  if (pans !== undefined) {
    const p = pans as { recipe?: unknown; yours?: unknown } | null;
    const recipe = storedPan(p?.recipe);
    const yours = storedPan(p?.yours);
    if (!recipe || !yours) return null;
    scale.pans = { recipe, yours };
  }
  return scale;
}

/** A piece of a shown line: changed by Fennl, or left as written where it might have been. */
export interface Piece {
  text: string;
  /** Fennl changed this (scaled or converted it): highlighted. */
  changed?: boolean;
  /** A weight in brackets Fennl couldn't place, left as written: marked. */
  unchanged?: boolean;
  /** An ingredient's amount Fennl put in a step's text (U70), brackets and all. */
  added?: boolean;
}

export interface ShownLine {
  pieces: Piece[];
  /** Any piece changed. */
  changed: boolean;
  /** The total of a package size whose count isn't whole: "24 oz in all". */
  total?: string;
}

export interface ShowOptions {
  factor: number;
  units: UnitSystem;
}

const plain = (text: string): ShownLine => ({ pieces: [{ text }], changed: false });

// ---------------------------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------------------------

/** Containers whose size can be written in brackets after them (spec.md F1). */
const CONTAINERS = new Set([
  "can",
  "bag",
  "box",
  "jar",
  "package",
  "stick",
  "carton",
  "bottle",
  "envelope",
  "block",
  "tub",
  "container",
  "sleeve",
  "pouch",
  "punnet",
]);

const FRACTIONS: [number, string, string][] = [
  [1 / 8, "1/8", "⅛"],
  [1 / 4, "1/4", "¼"],
  [1 / 3, "1/3", "⅓"],
  [3 / 8, "3/8", "⅜"],
  [1 / 2, "1/2", "½"],
  [5 / 8, "5/8", "⅝"],
  [2 / 3, "2/3", "⅔"],
  [3 / 4, "3/4", "¾"],
  [7 / 8, "7/8", "⅞"],
];

/**
 * The fractions a unit is measured in, as measuring cups and spoons come: cups in quarters and
 * thirds, tablespoons in halves, teaspoons in eighths and quarters; quarters and thirds otherwise.
 */
function fractionsFor(unit: string | null): number[] {
  if (unit === "teaspoon") return [1 / 8, 1 / 4, 1 / 2, 3 / 4];
  if (unit === "tablespoon") return [1 / 2];
  return [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];
}

/** The nearest written amount: a whole number and one of the unit's fractions. */
function nearest(value: number, unit: string | null): { whole: number; part: number } {
  const whole = Math.floor(value);
  const rest = value - whole;
  let best = { whole, part: 0, off: rest };
  for (const f of [...fractionsFor(unit), 1]) {
    const off = Math.abs(rest - f);
    if (off < best.off)
      best = f === 1 ? { whole: whole + 1, part: 0, off } : { whole, part: f, off };
  }
  // Never round something to nothing: the smallest fraction instead.
  if (best.whole === 0 && best.part === 0 && value > 0) {
    return { whole: 0, part: unit === "cup" ? 1 / 8 : (fractionsFor(unit)[0] ?? 1 / 4) };
  }
  return { whole: best.whole, part: best.part };
}

const METRIC = new Set([
  "gram",
  "kilogram",
  "milligram",
  "milliliter",
  "liter",
  "centiliter",
  "deciliter",
]);

/** A number written the way the unit is measured. */
export function amountText(value: number, unit: string | null, vulgar = false): string {
  if (unit && METRIC.has(unit)) {
    const step =
      unit === "kilogram"
        ? 0.01
        : unit === "liter"
          ? 0.05
          : unit === "milliliter" && value >= 500
            ? 10
            : value >= 100
              ? 5
              : value >= 10
                ? 1
                : 0.5;
    const rounded = Math.round(value / step) * step;
    return String(Number(rounded.toFixed(2)));
  }
  const { whole, part } = nearest(value, unit);
  const fraction = FRACTIONS.find(([v]) => Math.abs(v - part) < 1e-9);
  if (!fraction) return String(whole);
  const written = vulgar ? fraction[2] : fraction[1];
  if (whole === 0) return written;
  return vulgar ? `${whole}${written}` : `${whole} ${written}`;
}

/** The value a written number shows ("1 1/2", "¾", "2-3": the last of a range). */
function shownNumber(text: string): number {
  const last = text.split(/\s*(?:-|to|or)\s*/u).pop() ?? text;
  const vulgar = /^(\d*)\s*([¼-¾⅐-⅞])$/u.exec(last);
  const VULGAR: Record<string, number> = Object.fromEntries(FRACTIONS.map(([v, , u]) => [u, v]));
  if (vulgar) return Number(vulgar[1] || 0) + (VULGAR[vulgar[2] ?? ""] ?? 0);
  const mixed = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(last);
  if (mixed) return Number(mixed[1] ?? 0) + Number(mixed[2]) / Number(mixed[3]);
  const word = NUMBER_WORDS.indexOf(last.toLowerCase());
  if (word !== -1) return word;
  return Number(last);
}

/** The amount as it will read, for comparing ("1" or more is plural). */
const readsAsMany = (value: number) => value > 1 + 1e-9;

const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

// ---------------------------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------------------------

/** How Fennl writes a unit it converted to. */
const WRITTEN: Record<string, { one: string; many: string }> = {
  teaspoon: { one: "tsp", many: "tsp" },
  tablespoon: { one: "Tbsp", many: "Tbsp" },
  cup: { one: "cup", many: "cups" },
  "fluid ounce": { one: "fl oz", many: "fl oz" },
  ounce: { one: "oz", many: "oz" },
  pound: { one: "lb", many: "lb" },
  gram: { one: "g", many: "g" },
  kilogram: { one: "kg", many: "kg" },
  milliliter: { one: "ml", many: "ml" },
  liter: { one: "l", many: "l" },
};

/** Abbreviations, the same for one and many ("1 lb", "2 lb"). */
const ABBREVIATIONS = new Set(
  "t ts tsp tsps tspn tspns teas teasp tb tbs tbsp tbsps tbspn tbspns tbl tbls tblsp c oz lb lbs # g gm gms gr kg kgs mg ml mls l ltr cl dl pt pts qt qts gal fl oz floz pkg pkgs pkt pkts pk pks pc pcs doz dsp dsps dssp sq env envs ctn ctns btl btls".split(
    " ",
  ),
);

/** A unit word as written, made singular or plural to match the amount ("bag" and "bags"). */
function numbered(written: string, unit: Unit, many: boolean): string {
  const lower = written.toLowerCase().replace(/\.$/, "");
  if (ABBREVIATIONS.has(lower)) return written;
  const words = unit.words;
  const plurals = (w: string) => [`${w}s`, `${w}es`, w.endsWith("f") ? `${w.slice(0, -1)}ves` : ""];
  let target = lower;
  if (many) {
    const plural = plurals(lower).find((p) => p && words.includes(p));
    if (plural) target = plural;
  } else {
    const single = words.find((w) => plurals(w).includes(lower));
    if (single) target = single;
  }
  if (target === lower) return written;
  return written[0] === written[0]?.toUpperCase() && written[0] !== written[0]?.toLowerCase()
    ? target[0]?.toUpperCase() + target.slice(1)
    : target;
}

/** Where a unit is written inside an amount's text: the first spelling of it after the number. */
function unitWritten(span: string, unit: Unit): { at: number; text: string } | null {
  const spellings = [...unit.words, ...(unit.exact ?? [])].sort((a, b) => b.length - a.length);
  for (let i = 0; i < span.length; i++) {
    if (i > 0 && /[\p{L}]/u.test(span[i - 1] ?? "")) continue;
    for (const s of spellings) {
      const piece = span.slice(i, i + s.length);
      const exact = unit.exact?.includes(s);
      if (
        (exact ? piece === s : piece.toLowerCase() === s.toLowerCase()) &&
        !/[\p{L}]/u.test(span[i + s.length] ?? "")
      ) {
        return { at: i, text: piece };
      }
    }
  }
  return null;
}

/** The friendly US volume: tablespoons that make a clean fraction of a cup become cups. */
function friendlyVolume(
  ml: number,
  start: string,
  spoonsOnly = false,
): { value: number; unit: string } {
  const tsp = ml / 4.92892;
  const tbsp = ml / 14.7868;
  const cups = ml / 236.588;
  // Cups in quarters and thirds, tablespoons and teaspoons in halves: "4 tsp", not "1 1/3 Tbsp".
  const parts: Record<string, number[]> = {
    cup: [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4],
    tablespoon: [0, 1 / 2],
    teaspoon: [0, 1 / 4, 1 / 2, 3 / 4],
  };
  const clean = (v: number, unit: string) =>
    (parts[unit] ?? [0]).some(
      (f) => Math.abs(v - Math.floor(v) - f) < 0.02 || Math.abs(v - Math.ceil(v)) < 0.02,
    );
  if (start === "fluid ounce") return { value: ml / 29.5735, unit: start };
  if (
    !spoonsOnly &&
    (start === "teaspoon" || start === "tablespoon") &&
    tbsp >= 4 &&
    clean(cups, "cup")
  ) {
    return { value: cups, unit: "cup" };
  }
  if (start === "teaspoon" && tsp >= 3 && clean(tbsp, "tablespoon")) {
    return { value: tbsp, unit: "tablespoon" };
  }
  if (start === "teaspoon") return { value: tsp, unit: "teaspoon" };
  if (start === "tablespoon") {
    if (tbsp < 1 && clean(tsp, "teaspoon")) return { value: tsp, unit: "teaspoon" };
    return { value: tbsp, unit: "tablespoon" };
  }
  // Under a cup that isn't a clean quarter or third: tablespoons ("9 Tbsp", not "5/8 cup").
  if (cups < 1 && tbsp >= 1 && !clean(cups, "cup") && clean(tbsp, "tablespoon")) {
    return { value: tbsp, unit: "tablespoon" };
  }
  // Cups, and anything converted from metric.
  if (cups >= 0.25 || start === "cup") {
    if (cups < 0.25 && tbsp >= 1) return { value: tbsp, unit: "tablespoon" };
    if (cups < 0.25) return { value: tsp, unit: "teaspoon" };
    return { value: cups, unit: "cup" };
  }
  if (tbsp >= 1) return { value: tbsp, unit: "tablespoon" };
  return { value: tsp, unit: "teaspoon" };
}

/** The friendly US weight: ounces that make a clean quarter pound or more become pounds. */
function friendlyWeight(grams: number, start: string): { value: number; unit: string } {
  const oz = grams / 28.3495;
  const lb = grams / 453.592;
  if (start === "pound")
    return lb < 0.25 ? { value: oz, unit: "ounce" } : { value: lb, unit: "pound" };
  // From metric, a pound or more reads in pounds when it comes out close: "2 1/4 lb" for 1 kg,
  // not "35 1/4 oz"; 500 g stays "17 2/3 oz", since "1 lb" would be 10% off.
  if (start === "gram" && lb >= 1) {
    const { whole, part } = nearest(lb, "pound");
    if (Math.abs(whole + part - lb) / lb < 0.03) return { value: lb, unit: "pound" };
  }
  if (oz >= 16) {
    const { whole, part } = nearest(lb, "pound");
    if (Math.abs(whole + part - lb) < 0.01) return { value: lb, unit: "pound" };
  }
  return { value: oz, unit: "ounce" };
}

/**
 * An amount in a unit, scaled and in the unit system chosen. Units that aren't volumes or weights
 * (cans, cloves) only scale.
 */
function converted(
  value: number,
  unitName: string | null,
  units: UnitSystem,
  scaled: boolean,
): { value: number; unit: string | null } {
  const unit = unitName ? unitNamed(unitName) : undefined;
  if (!unit?.base || (unit.kind !== "volume" && unit.kind !== "weight")) {
    return { value, unit: unitName };
  }
  const base = value * unit.base;
  const metricUnit = METRIC.has(unit.name);
  const spoon = unit.name === "teaspoon" || unit.name === "tablespoon";
  if (units === "metric" && !metricUnit && !spoon) {
    if (unit.kind === "weight") {
      return base >= 1000
        ? { value: base / 1000, unit: "kilogram" }
        : { value: base, unit: "gram" };
    }
    return base >= 1000
      ? { value: base / 1000, unit: "liter" }
      : { value: base, unit: "milliliter" };
  }
  if (units === "us" && metricUnit) {
    return unit.kind === "weight"
      ? friendlyWeight(base, "gram")
      : friendlyVolume(base, "milliliter");
  }
  // In its own system: written the friendly way once scaled (spoons stay spoons in metric).
  if (scaled && !metricUnit) {
    return unit.kind === "weight"
      ? friendlyWeight(base, unit.name)
      : friendlyVolume(base, unit.name, units === "metric");
  }
  if (scaled && metricUnit) {
    if (unit.name === "gram" && base >= 1000) return { value: base / 1000, unit: "kilogram" };
    if (unit.name === "milliliter" && base >= 1000) return { value: base / 1000, unit: "liter" };
  }
  return { value, unit: unit.name };
}

// ---------------------------------------------------------------------------------------------
// Amounts
// ---------------------------------------------------------------------------------------------

/**
 * An amount written anew: scaled by `factor` (1 to leave the number) and in the unit system
 * chosen, in the same style as written (a "½" stays a "½", "Two" stays a word). Null when it
 * reads exactly as before.
 */
function rewrite(
  text: string,
  a: IngredientAmount,
  factor: number,
  units: UnitSystem,
  friendly = true,
): { text: string; value: number; unit: string | null } | null {
  const span = text.slice(a.start, a.end);
  const approx = APPROX.exec(span)?.[0] ?? "";
  const unit = a.unit ? unitNamed(a.unit) : undefined;
  const scaled = factor !== 1;
  if (a.between) return rewriteBetween(text, a, a.between, factor);
  // "1 cup plus 1 tablespoon" doubled: "2 cups plus 2 tbsp" when "2 1/4 cups" would be off
  // (U28 review): the most of the first unit that's written cleanly, then the rest in the second.
  const roughly =
    a.approximate ||
    /(?:\b(?:about|approximately|approx\.?|around|roughly)|~)\s*$/iu.test(text.slice(0, a.start));
  if (a.parts?.length === 2 && scaled && units === "written" && unit?.base && !roughly) {
    const whole = rewrite(text, plainAmount(a), factor, units, friendly);
    const total = a.low * factor * unit.base;
    if (whole && Math.abs(shownBase(whole) - total) > total * 0.015) {
      const split = splitJoined(text, a, a.parts, total, units);
      if (split) return { text: split, value: a.low * factor, unit: a.unit };
    }
    return whole;
  }
  const low = converted(a.low * factor, a.unit, units, scaled && friendly);
  // Not scaled and still in its own unit: exactly as written.
  if (!scaled && low.unit === a.unit) return null;
  const high =
    a.high === null ? null : converted(a.high * factor, a.unit, units, scaled && friendly);
  // A range keeps one unit: the low end's.
  const highValue =
    high === null
      ? null
      : low.unit === high.unit
        ? high.value
        : (a.high ?? 0) * factor * ((unit?.base ?? 1) / (unitNamed(low.unit ?? "")?.base ?? 1));
  const vulgar = /[¼-¾⅐-⅞]/u.test(span);
  // "14.5-oz" stays a decimal, in the same unit.
  const decimal = /\d\.\d/.test(span) && low.unit === a.unit && !(low.unit && METRIC.has(low.unit));
  const number = (v: number) =>
    decimal ? String(Number(v.toFixed(2))) : amountText(v, low.unit, vulgar);
  // "Two 28-ounce cans": a small whole number written as a word stays a word.
  const word = /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/iu.exec(
    span.slice(approx.length),
  )?.[0];
  let numberText = number(low.value);
  if (
    word &&
    highValue === null &&
    Number.isInteger(Number(numberText)) &&
    Number(numberText) <= 12
  ) {
    const w = NUMBER_WORDS[Number(numberText)] ?? numberText;
    numberText = word[0] === word[0]?.toUpperCase() ? w[0]?.toUpperCase() + w.slice(1) : w;
  }
  if (highValue !== null) {
    const joiner = /\s+to\s+|\s+or\s+/iu.exec(span)?.[0] ?? "-";
    numberText += joiner + number(highValue);
  }
  const shownValue = shownNumber(numberText);
  const many = readsAsMany(shownValue);
  let unitText = "";
  let gap = "";
  const written = unit ? unitWritten(span.slice(approx.length), unit) : null;
  if (unit && !written && low.unit === unit.name) {
    // "2 (14.5-oz) cans": the unit is written after the size, not here. Only the number.
  } else if (unit) {
    if (low.unit === unit.name && written) {
      const before = span.slice(approx.length, approx.length + written.at);
      gap = /[-‐‑]\s*$/u.test(before) ? "-" : /\s$/u.test(before) ? " " : "";
      // "28-ounce cans": a size before a noun stays singular.
      unitText = gap === "-" ? written.text : numbered(written.text, unit, many);
    } else if (low.unit) {
      const w = WRITTEN[low.unit];
      unitText = w ? (many ? w.many : w.one) : low.unit;
      gap = " ";
    }
  }
  // A combined amount ("1 pound 4 ounces") is written in its first unit.
  const out = `${approx}${numberText}${gap}${unitText}`;
  if (out === span) return null;
  return { text: out, value: low.value, unit: low.unit };
}

/** An amount without its joined parts or the words between its number and unit. */
const plainAmount = (a: IngredientAmount): IngredientAmount => ({
  low: a.low,
  high: a.high,
  unit: a.unit,
  role: a.role,
  approximate: a.approximate,
  start: a.start,
  end: a.end,
});

/** What a rewritten amount shows, in grams or millilitres: "2 1/4 cups" is 532 ml. */
function shownBase(r: { text: string; unit: string | null }): number {
  const written = r.text.slice(APPROX.exec(r.text)?.[0].length ?? 0);
  const number = /^[\d¼-¾⅐-⅞][\d\s/.¼-¾⅐-⅞]*/u.exec(written)?.[0].trim() ?? "";
  return shownNumber(number) * (unitNamed(r.unit ?? "")?.base ?? 0);
}

/**
 * A joined amount ("1 cup plus 1 tablespoon") scaled to `total` (grams or millilitres) and written
 * in its two units: as much of the first as is written cleanly, then the rest in the second
 * (which may become teaspoons). Null when that isn't exact either.
 */
function splitJoined(
  text: string,
  a: IngredientAmount,
  parts: NonNullable<IngredientAmount["parts"]>,
  total: number,
  units: UnitSystem,
): string | null {
  const [first, second] = parts;
  const one = unitNamed(first?.unit ?? "");
  const two = unitNamed(second?.unit ?? "");
  if (!first || !second || !one?.base || !two?.base || first.low <= 0 || second.low <= 0) {
    return null;
  }
  // Cups in their fractions ("1 1/2 cups plus 1 1/2 tbsp"); anything else whole ("1 lb 14 oz",
  // "6 tablespoons plus 2 teaspoons").
  const inFirst = total / one.base;
  let most = Math.floor(inFirst + 1e-9);
  for (const f of one.name === "cup" ? fractionsFor(one.name) : []) {
    if (Math.floor(inFirst) + f <= inFirst + 1e-9) most = Math.max(most, Math.floor(inFirst) + f);
  }
  const rest = total - most * one.base;
  if (rest <= total * 0.015) return null;
  const plain = { ...plainAmount(a), high: null, approximate: false };
  // Less than one of the first unit: all of it in the second ("10 oz" for half of "1 lb 4 oz").
  const tail = rewrite(text, { ...plain, ...second }, rest / two.base / second.low, units, true);
  const tailText = tail?.text ?? text.slice(second.start, second.end);
  const tailBase = tail ? shownBase(tail) : second.low * two.base;
  if (most <= 0) {
    if (Math.abs(tailBase - total) > total * 0.015) return null;
    return tailText;
  }
  const head = rewrite(text, { ...plain, ...first }, most / first.low, units, false);
  const headText = head?.text ?? text.slice(first.start, first.end);
  const headBase = head ? shownBase(head) : first.low * one.base;
  if (Math.abs(headBase + tailBase - total) > total * 0.015) return null;
  return `${headText}${text.slice(first.end, second.start)}${tailText}`;
}

/**
 * "1 heaping tablespoon", "2 large cloves" (U28): only the number changes. The words between it
 * and its unit stay, and so does the unit: a heaping tablespoon isn't a sixteenth of a heaping
 * cup, so it's never written another way or converted.
 */
function rewriteBetween(
  text: string,
  a: IngredientAmount,
  between: { start: number; end: number },
  factor: number,
): { text: string; value: number; unit: string | null } | null {
  if (factor === 1) return null;
  const numberEnd = a.start + text.slice(a.start, between.start).trimEnd().length;
  const head = text.slice(a.start, numberEnd);
  const approx = APPROX.exec(head)?.[0] ?? "";
  const vulgar = /[¼-¾⅐-⅞]/u.test(head);
  let numberText = amountText(a.low * factor, a.unit, vulgar);
  const word = /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/iu.exec(
    head.slice(approx.length),
  )?.[0];
  if (word && a.high === null && Number.isInteger(Number(numberText)) && Number(numberText) <= 12) {
    const w = NUMBER_WORDS[Number(numberText)] ?? numberText;
    numberText = word[0] === word[0]?.toUpperCase() ? w[0]?.toUpperCase() + w.slice(1) : w;
  }
  if (a.high !== null) {
    const joiner = /\s+to\s+|\s+or\s+/iu.exec(head)?.[0] ?? "-";
    numberText += joiner + amountText(a.high * factor, a.unit, vulgar);
  }
  let middle = text.slice(numberEnd, a.end);
  const unit = a.unit ? unitNamed(a.unit) : undefined;
  const from = between.end - numberEnd;
  const written = unit ? unitWritten(middle.slice(from), unit) : null;
  if (unit && written) {
    const at = from + written.at;
    const next = numbered(written.text, unit, readsAsMany(shownNumber(numberText)));
    middle = middle.slice(0, at) + next + middle.slice(at + written.text.length);
  }
  const out = `${approx}${numberText}${middle}`;
  return out === text.slice(a.start, a.end)
    ? null
    : { text: out, value: a.low * factor, unit: a.unit };
}

/** The numbers an amount's text shows, one or both ends of a range: "6 Tbsp" 6, "3/4 to 7/8". */
function shownEnds(text: string): number[] {
  const written = text.slice(APPROX.exec(text)?.[0].length ?? 0);
  return written.split(/\s+(?:to|or)\s+|\s*[-–]\s*/u).map((piece) => {
    const number = /^[\d¼-¾⅐-⅞][\d\s/.¼-¾⅐-⅞]*/u.exec(piece.trim())?.[0].trim() ?? "";
    return shownNumber(number);
  });
}

/** How far off what `r` shows is from `a` scaled, at its worse end (0 when exact). */
function amountOff(
  r: { text: string; unit: string | null },
  a: IngredientAmount,
  factor: number,
): number {
  const base = unitNamed(r.unit ?? "")?.base ?? 1;
  const from = unitNamed(a.unit ?? "")?.base ?? 1;
  const ends = shownEnds(r.text);
  const wants = a.high === null ? [a.low] : [a.low, a.high];
  if (ends.length !== wants.length) return Infinity;
  return Math.max(
    ...wants.map((w, k) => {
      const want = w * factor * from;
      return Math.abs((ends[k] ?? 0) * base - want) / want;
    }),
  );
}

/** A part's number alone, scaled in its own unit; how far off it is; whether it's as written. */
function numberOnly(text: string, a: IngredientAmount, factor: number) {
  // (Null from `rewrite` when the number reads the same as written.)
  const written = text.slice(a.start, a.end);
  const r = rewrite(text, a, factor, "written", false);
  const shown = r?.text ?? written;
  return {
    text: shown,
    same: shown === written,
    off: amountOff({ text: shown, unit: a.unit }, a, factor),
  };
}

/**
 * An amount whose unit is written with another amount on the line (U28): "2" and "1" in "3 Tbsp
 * butter, divided (2 for the pan, 1 for the crust)", "1 1/2" in "1 1/2 and 1/2 cups". While that
 * amount is shown in the same unit, only the number changes ("6 Tbsp butter, divided (4 for the
 * pan, 2 for the crust)"); once it's shown in another ("355 ml"), this one says its unit too.
 */
function sharedUnitRewrite(
  text: string,
  a: IngredientAmount,
  amounts: readonly IngredientAmount[],
  factor: number,
  units: UnitSystem,
): string | null {
  const from = a.unitFrom;
  const source = amounts.find(
    (s) => !s.unitFrom && from && s.start === from.start && s.end === from.end,
  );
  const sourceFactor = source && source.role !== "main" && saysEach(text, source) ? 1 : factor;
  const shown = source ? (rewrite(text, source, sourceFactor, units)?.unit ?? source.unit) : a.unit;
  if (shown === a.unit) {
    // Only the numbers, when the shared unit says each part exactly; otherwise every part in a
    // unit that says it, as a plain amount would be ("1 cup cheese, divided (3/4 …, 1/4 …)"
    // halved: "6 Tbsp …, 2 Tbsp …", never "1/3" for 3/8 cup).
    const parts = amounts.filter(
      (s) => from && s.unitFrom?.start === from.start && s.unitFrom.end === from.end,
    );
    if (!a.unit || parts.every((p) => numberOnly(text, p, factor).off <= 0.015)) {
      const r = numberOnly(text, a, factor);
      return r.same ? null : r.text;
    }
    const plainNumber = numberOnly(text, a, factor);
    const friendly = rewrite(text, a, factor, "written");
    const best =
      friendly && amountOff(friendly, a, factor) <= plainNumber.off
        ? friendly
        : { ...plainNumber, unit: a.unit };
    if (best.unit !== a.unit) return best.text;
    // Still in the shared unit while another part isn't: it says its unit too ("6 Tbsp and 1/8
    // cup" would read as an eighth of a tablespoon).
    const w = WRITTEN[a.unit];
    const many = readsAsMany(shownNumber(best.text.slice(APPROX.exec(best.text)?.[0].length ?? 0)));
    return `${best.text} ${w ? (many ? w.many : w.one) : a.unit}`;
  }
  const r = rewrite(text, a, factor, units);
  if (!r) return null;
  if (r.unit !== a.unit || !r.unit) return r.text;
  // Still in its own unit while the other changed ("½ cup butter, divided (2 Tbsp …)").
  const w = WRITTEN[r.unit];
  const many = readsAsMany(shownNumber(r.text.slice(APPROX.exec(r.text)?.[0].length ?? 0)));
  return `${r.text} ${w ? (many ? w.many : w.one) : r.unit}`;
}

/** Pieces of `text` with the replacements put in, each marked as changed. */
function piecesOf(
  text: string,
  edits: { start: number; end: number; text: string; unchanged?: boolean }[],
): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  for (const e of [...edits].sort((x, y) => x.start - y.start)) {
    if (e.start < at) continue;
    if (e.start > at) pieces.push({ text: text.slice(at, e.start) });
    pieces.push(e.unchanged ? { text: e.text, unchanged: true } : { text: e.text, changed: true });
    at = e.end;
  }
  if (at < text.length) pieces.push({ text: text.slice(at) });
  return pieces;
}

/** "about 6 oz each": one thing's size, which never scales. */
const saysEach = (text: string, a: IngredientAmount) =>
  /^[\s.,]*(?:each|apiece)\b/iu.test(text.slice(a.end));

/** Words after a count that describe it, never the thing counted ("2 medium", "4 whole"). */
const DESCRIBING =
  /^(?:large|medium|small|whole|big|ripe|fresh|raw|cooked|extra|total|each|more|split|halved|lg|med|sm|standard|size|sized|in|all|or|so)$/iu;

/**
 * The word a count in the middle of a line counts: "lemons" in "(from 2 lemons)", "yolk" in "plus
 * 1 yolk", "lemon" in "Juice of 1 large lemon, …". Null when it isn't plain.
 */
function countedNoun(
  text: string,
  from: number,
): { start: number; end: number; word: string } | null {
  const m =
    /^((?:\s+[\p{L}'-]+){1,4}?)(?=\s*(?:[,;:)\]*†.]|$|\s+(?:or|and|plus|for|from|to|each|per|about)\b))/u.exec(
      text.slice(from),
    );
  if (!m?.[1]) return null;
  if (/^\s+(?:for|from|to|of|per|each|or|and|plus|the|a|an|in|at|with)\b/iu.test(m[1])) return null;
  const last = /([\p{L}]+)$/u.exec(m[1]);
  const word = last?.[1] ?? "";
  if (!word || DESCRIBING.test(word) || /ed$/iu.test(word)) return null;
  const end = from + m[1].length;
  return { start: end - word.length, end, word };
}

/**
 * The words of an item that end in what's counted: "large eggs" in "large eggs plus 1 yolk",
 * "beefsteak tomatoes" in "beefsteak tomatoes or 4 plum tomatoes", "egg" in "egg beaten with 1
 * tablespoon milk", "pie crust" in "pie crust 9-inch". The whole item when nothing follows it.
 */
function itemNoun(item: string): string {
  // What's done to it, or said about it: "beaten with …", "peeled and cut …", "that has …".
  const done = item.replace(
    /(?<=\p{L})\s+(?:(?:\p{L}{3,}(?<!e)ed|beaten|cut)\s+(?:with|to|and|into|in|until|for)|that|which|who)(?![\p{L}]).*$/su,
    "",
  );
  const lastDone = /([\p{L}]+)$/u.exec(done)?.[1] ?? "";
  const words = done && !DESCRIBING.test(lastDone) ? done : item;
  // A second count or a size: "plus 1 yolk", "or 4 plum tomatoes", "in 16 pieces", "9-inch".
  const second = words.search(
    /\s+(?:(?:or|plus|\+|and|in|into|with|for)\s+(?:about\s+)?(?:[\d¼-¾⅐-⅞]|(?:one|two|three|four|five|six)(?![\p{L}]))|[\d¼-¾⅐-⅞][\d\s/.½¼¾-]*(?:[-‐‑\s]?(?:inch(?:es)?|in\.?|cm)(?![\p{L}])|[x×]\s*\d|by\s+\d))/iu,
  );
  return second > 0 ? words.slice(0, second) : words;
}

/** "1 egg" doubled is "2 eggs": the item's last word, made plural or singular, when it's simple. */
/** Words that are the same for one and many: "24 ravioli", "2 lb shrimp". */
const SAME_FOR_MANY =
  /^(?:ravioli|tortellini|tortelloni|gnocchi|cannelloni|cannoli|biscotti|panini|spaghetti|macaroni|salami|pepperoni|sushi|fish|shrimp|salmon|trout|cod|tuna|deer|sheep|moose|bison|squid|edamame|tofu|tempeh)$/iu;

function numberedItem(word: string, many: boolean): string {
  const lower = word.toLowerCase();
  if (SAME_FOR_MANY.test(lower)) return word;
  if (many) {
    if (/(?:s|x|z|ch|sh)$/.test(lower)) return /s$/.test(lower) ? word : `${word}es`;
    if (/[^aeiou]y$/.test(lower)) return `${word.slice(0, -1)}ies`;
    if (/(?:tomato|potato)$/.test(lower)) return `${word}es`;
    if (/(?:leaf|loaf)$/.test(lower)) return `${word.slice(0, -1)}ves`;
    return `${word}s`;
  }
  if (/ies$/.test(lower)) return `${word.slice(0, -3)}y`;
  if (/(?:tomato|potato)es$/.test(lower)) return word.slice(0, -2);
  if (/(?:leaves|loaves)$/.test(lower)) return `${word.slice(0, -3)}f`;
  if (/(?:ch|sh|x|z)es$/.test(lower)) return word.slice(0, -2);
  if (/[^s]s$/.test(lower)) return word.slice(0, -1);
  return word;
}

// ---------------------------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------------------------

/**
 * An ingredient line as it's shown, scaled by `factor` and in the unit system chosen. A line
 * held at its written amount only converts.
 */
export function showIngredient(text: string, options: ShowOptions, held = false): ShownLine {
  const factor = held ? 1 : options.factor;
  if (factor === 1 && options.units === "written") return plain(text);
  const read = readIngredient(text);
  const main = read.amounts.find((a) => a.role === "main");
  const mainUnit = main?.unit ? unitNamed(main.unit) : undefined;
  // A line that already gives the amount in the system chosen ("1 cup / 240 ml", "2 lb (900 g)")
  // isn't converted: its own words are the conversion.
  const inSystem = (a: IngredientAmount) => {
    const u = a.unit ? unitNamed(a.unit) : undefined;
    if (!u || (u.kind !== "volume" && u.kind !== "weight")) return false;
    const metric = METRIC.has(u.name);
    return options.units === "metric" ? metric : options.units === "us" ? !metric : false;
  };
  const pair = read.amounts.filter((a) => a.role === "main" || a.role === "alternate");
  const units: UnitSystem =
    pair.some(inSystem) && pair.some((a) => !inSystem(a)) ? "written" : options.units;
  const edits: { start: number; end: number; text: string; unchanged?: boolean }[] = [];
  let total: string | undefined;
  let mainValue: number | null = null;

  for (const a of read.amounts) {
    // An amount sharing another's unit ("2" in "3 Tbsp butter, divided (2 for the pan, …)"):
    // its unit is written only once that amount is shown in another.
    if (a.unitFrom) {
      const r = sharedUnitRewrite(text, a, read.amounts, factor, units);
      if (r) edits.push({ start: a.start, end: a.end, text: r });
      if (a.role === "main") mainValue = a.low * factor;
      continue;
    }
    if (a.role === "main") {
      // "a spoonful of honey", "a glass of wine": left as written, as "a pinch" and "a handful"
      // are (U28 part 2); "1 spoonful" scales.
      if (
        PACE_MEASURES.has(a.unit ?? "") &&
        /^(?:a|an)\b/iu.test(text.slice(a.start, a.end).replace(APPROX, ""))
      ) {
        continue;
      }
      const r = rewrite(text, a, factor, units);
      mainValue = a.low * factor;
      if (r) edits.push({ start: a.start, end: a.end, text: r.text });
      // "2 (14.5-oz) cans" halved: "1 (14.5-oz) can". The container is written after the size.
      const unit = a.unit ? unitNamed(a.unit) : undefined;
      if (r && unit?.kind === "count" && !unitWritten(text.slice(a.start, a.end), unit)) {
        const after = unitWritten(text.slice(a.end), unit);
        if (after) {
          const start = a.end + after.at;
          const next = numbered(after.text, unit, readsAsMany(shownNumber(r.text)));
          if (next !== after.text)
            edits.push({ start, end: start + after.text.length, text: next });
        }
      }
      continue;
    }
    if (a.role === "size") {
      // "2 (14.5-oz) cans", "Four 5-ounce breasts": each one's size never scales. Converted only
      // in brackets: "1 7 g envelope" would read as two amounts.
      const bracketed = /[([]\s*$/u.test(text.slice(0, a.start));
      const r = rewrite(text, a, 1, bracketed ? units : "written");
      // "or 1 can (14 oz)" doubled: "or 2 cans (14 oz each)".
      const owner = read.amounts.find(
        (o) =>
          o.role === "other" &&
          o.end <= a.start &&
          /^\s*[([]\s*$/u.test(text.slice(o.end, a.start)) &&
          CONTAINERS.has(o.unit ?? ""),
      );
      const each =
        !!owner &&
        factor !== 1 &&
        readsAsMany(owner.low * factor) &&
        /^\s*[)\]]/u.test(text.slice(a.end)) &&
        !saysEach(text, a);
      if (r || each) {
        const shown = (r?.text ?? text.slice(a.start, a.end)) + (each ? " each" : "");
        edits.push({ start: a.start, end: a.end, text: shown });
      }
      continue;
    }
    if (a.role === "alternate") {
      if (main && mainUnit && CONTAINERS.has(mainUnit.name)) {
        // "1 bag (16 oz)": one package's size. Stays, and says "each" once scaled.
        const r = rewrite(text, a, 1, units);
        const size = r?.text ?? text.slice(a.start, a.end);
        const count = main.low * factor;
        // Not twice when the recipe already says it: "2 cans (15 oz each)".
        const saysEach = /^[\s.,]*each\b/iu.test(text.slice(a.end));
        let shown = factor !== 1 && !saysEach ? `${size} each` : size;
        if (factor !== 1 && !saysEach && !Number.isInteger(Math.round(count * 1000) / 1000)) {
          // In the size's own unit, so the two can be compared: "16 oz each, 24 oz in all".
          const all = rewrite(text, { ...a, high: null }, count, units, false);
          total = `${all?.text ?? text.slice(a.start, a.end)} in all`;
          shown += `, ${total}`;
        }
        if (shown !== text.slice(a.start, a.end))
          edits.push({ start: a.start, end: a.end, text: shown });
        continue;
      }
      if (mainUnit && mainUnit.kind === "count") {
        // "2 slices (1 oz)": can't tell whether that's each or all of them. Left as written; it
        // still converts when the recipe isn't scaled (either way, the number is the same).
        if (factor === 1) {
          const r = rewrite(text, a, 1, units);
          if (r) edits.push({ start: a.start, end: a.end, text: r.text });
        } else {
          edits.push({
            start: a.start,
            end: a.end,
            text: text.slice(a.start, a.end),
            unchanged: true,
          });
        }
        continue;
      }
      // "1 cup (240 g)": the same amount another way. Scales with it. In the same system as the
      // main amount, it keeps its own unit: "1/2 cup (8 Tbsp)" doubled is "1 cup (16 Tbsp)".
      const sameSystem =
        !!a.unit &&
        !!main?.unit &&
        a.unit !== main.unit &&
        unitNamed(a.unit)?.kind === mainUnit?.kind &&
        METRIC.has(a.unit) === METRIC.has(main.unit);
      const r = rewrite(text, a, factor, units, !sameSystem);
      if (r) edits.push({ start: a.start, end: a.end, text: r.text });
      continue;
    }
    // Other amounts on the line ("or 1 teaspoon extract", "(113g)", "(2 lemons)", "plus 1 yolk",
    // "(1 packet)") scale; one thing's size doesn't ("about 6 oz each").
    const unit = a.unit ? unitNamed(a.unit) : undefined;
    if (unit?.kind === "length" || unit?.kind === "imprecise") continue;
    // "cut into 6 pieces", "divide into 4 portions": how to cut each one, not how much.
    if ((!unit || unit.kind === "count") && /\b(?:into|in)\s+$/iu.test(text.slice(0, a.start)))
      continue;
    const r = rewrite(text, a, saysEach(text, a) ? 1 : factor, units);
    // "1 1/2 and 1/2 cups" doubled: "3 and 1 cups", the unit both amounts share staying plural.
    const shares = read.amounts.some((o) => o.unitFrom?.start === a.start);
    if (r && shares && r.unit === a.unit && /\p{L}s$/u.test(text.slice(a.start, a.end))) {
      r.text = r.text.replace(/(\p{L}+)$/u, (w) => {
        const u = unitNamed(a.unit ?? "");
        const many = [`${w}s`, `${w}es`].find((m) => u?.words.includes(m.toLowerCase()));
        return many ?? w;
      });
    }
    if (r) edits.push({ start: a.start, end: a.end, text: r.text });
    // "(1 lemon)" doubled: "(2 lemons)".
    if (!unit && r) {
      const noun = countedNoun(text, a.end);
      if (noun) {
        const next = numberedItem(noun.word, readsAsMany(shownNumber(r.text)));
        if (next !== noun.word) edits.push({ start: noun.start, end: noun.end, text: next });
      }
    }
  }

  // "1 egg" doubled: "2 eggs". Only a plain count with no unit, and only the item's last word.
  if (main && !main.unit && mainValue !== null && read.item && factor !== 1) {
    const wasMany = readsAsMany(main.high ?? main.low);
    const isMany = readsAsMany((main.high ?? main.low) * factor);
    if (wasMany !== isMany) {
      const item = itemNoun(read.item);
      const at = text.indexOf(item, main.end);
      // "2 large eggs plus 1 yolk": the eggs. "1 large or 2 small shallots": just a describing
      // word, so nothing to change.
      const lastWord = /([\p{L}]+)$/u.exec(item);
      const describes = (w: string) => DESCRIBING.test(w) || /(?<!veget)able$|ible$/iu.test(w);
      const last = lastWord && !describes(lastWord[1] ?? "") ? lastWord : null;
      // "Juice of 1 lemon" (U28): the count isn't first, so the word after it.
      const noun = at === -1 ? countedNoun(text, main.end) : null;
      if (at !== -1 && last) {
        const start = at + item.length - (last[1]?.length ?? 0);
        const word = last[1] ?? "";
        const next = numberedItem(word, isMany);
        if (next !== word) edits.push({ start, end: start + word.length, text: next });
      } else if (noun) {
        const next = numberedItem(noun.word, isMany);
        if (next !== noun.word) edits.push({ start: noun.start, end: noun.end, text: next });
      }
    }
  }

  const pieces = piecesOf(text, edits);
  return { pieces, changed: pieces.some((p) => p.changed), ...(total ? { total } : {}) };
}

// One piece's size in a step ("¼ cupfuls (60 ml) of the mixture into balls", "¼ cup of batter
// per pancake"): a bigger batch makes more pieces, not bigger ones (owner's choice 2026-10-25).
const PIECES =
  "(?:cookie|biscuit|muffin|cupcake|pancake|crepe|fritter|ball|patty|patties|portion|piece|tart|ramekin|mou?ld|hole|case|liner|round|mound|log)s?";
const PORTION_AFTER = new RegExp(
  [
    // "… of the mixture into balls", "… of batter per pancake", "… of dough onto the tray"
    String.raw`^\s*(?:\([^)]*\)\s*)?(?:of\s+)?(?:the\s+|this\s+|that\s+|your\s+)?(?:[a-z]+\s+)?(?:mixture|batter|dough|filling)\b[^.;!?]*?\b(?:into|onto|per|each)\b`,
    // "… per cookie", "… into each muffin case"
    String.raw`^[^.;!?,]*?\b(?:per|for\s+each|in\s+each|into\s+each)\s+(?:[a-z]+\s+)?${PIECES}\b`,
    // "… into balls"
    String.raw`^\s*(?:\([^)]*\)\s*)?(?:into|onto)\s+(?:[a-z]+\s+)?(?:balls|rounds|mounds|patties|logs)\b`,
    // "Roll into 1 tablespoon balls", "1/4 cup portions"
    String.raw`^\s*(?:[-‐‑]?\s*sized?\s+)?(?:balls|rounds|mounds|patties|logs|portions|scoops|dollops|disks|discs)\b`,
  ].join("|"),
  "iu",
);

// "tablespoonfuls (30 ml)": the size of a spoonful, in brackets.
const SPOONFUL_BEFORE = /\b[a-z]+fuls?\s*\(\s*$/iu;

const isPortion = (text: string, a: IngredientAmount) =>
  PORTION_AFTER.test(text.slice(a.end)) || SPOONFUL_BEFORE.test(text.slice(0, a.start));

/**
 * A step as it's shown: amounts with a measuring unit scale and convert ("1/2 cup of the sugar");
 * times, temperatures, pan sizes, plain counts and one piece's size stay as written (a piece's
 * size still converts).
 */
export function showStep(text: string, options: ShowOptions): ShownLine {
  return showStepPart(text, 0, text.length, options);
}

/**
 * Part of a step (`text.slice(start, end)`) as the whole step shows it: "1 teaspoon of the jam"
 * in "… into each ball" stays a teaspoon, as it does in the step (U16).
 */
export function showStepPart(
  text: string,
  start: number,
  end: number,
  options: ShowOptions,
): ShownLine {
  const part = text.slice(start, end);
  if (options.factor === 1 && options.units === "written") return plain(part);
  const edits: { start: number; end: number; text: string }[] = [];
  for (const found of amountsWithin(text)) {
    // "Stir in 2 tbsp. Serve.": the full stop also ends the sentence, so it stays as written.
    const stop =
      found.end > found.start + 1 &&
      text[found.end - 1] === "." &&
      /^(?:\s+[\p{Lu}\d"“(]|\s*$)/u.test(text.slice(found.end));
    const a = stop ? { ...found, end: found.end - 1 } : found;
    if (a.start < start || a.end > end) continue;
    const unit = a.unit ? unitNamed(a.unit) : undefined;
    if (!unit || (unit.kind !== "volume" && unit.kind !== "weight")) continue;
    // "adding one spoonful at a time and letting it soak in", "about 1 spoonful of filling in
    // each": in a method a spoonful, a mug or a glass is mostly a pace or a portion (U28 part 2).
    if (PACE_MEASURES.has(unit.name)) continue;
    // "Add 1 (15-oz) can": one package's size never scales, and converts only in brackets (U28).
    const size = a.role === "size";
    const bracketed = /[([]\s*$/u.test(text.slice(0, a.start));
    const factor = size || isPortion(text, a) ? 1 : options.factor;
    const r = rewrite(text, a, factor, size && !bracketed ? "written" : options.units);
    if (r) edits.push({ start: a.start - start, end: a.end - start, text: r.text });
  }
  const pieces = piecesOf(part, edits);
  return { pieces, changed: pieces.some((p) => p.changed) };
}

/** Servings once scaled: the count, and the first number in the words ("about 12 pancakes"). */
export function scaledServings(servings: RecipeServings, factor: number): RecipeServings {
  if (factor === 1) return servings;
  // People and pieces come whole: "Serves 18", not 18.4 (a pan's factor rarely comes out even).
  const count = servings.count === null ? null : Math.max(1, Math.round(servings.count * factor));
  return { count, yield: servings.yield ? scaledYield(servings.yield, factor) : servings.yield };
}

/** A count in a yield: whole from 3 up ("about 22 pancakes"), a fraction below ("1½ loaves"). */
const countText = (value: number) =>
  value >= 3 ? String(Math.round(value)) : amountText(value, null);

function scaledYield(words: string, factor: number): string {
  // "One 12x17-inch loaf": a number word first stays a word while it can.
  const word = /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/iu.exec(words);
  if (word) {
    const value = NUMBER_WORDS.indexOf(word[1]?.toLowerCase() ?? "") * factor;
    const next =
      Number.isInteger(value) && value <= 12
        ? (NUMBER_WORDS[value] ?? "")
        : amountText(value, null);
    const cased =
      word[1]?.[0] === word[1]?.[0]?.toUpperCase() && /^\p{L}/u.test(next)
        ? next[0]?.toUpperCase() + next.slice(1)
        : next;
    // "one 9-inch cake" doubled is "two 9-inch cakes": its last word made plural or singular.
    const rest = words
      .slice(word[0].length)
      .replace(
        /(\s)(\p{Ll}+)$/u,
        (_all, gap: string, item: string) => `${gap}${numberedItem(item, readsAsMany(value))}`,
      );
    return cased + rest;
  }
  // The first number that isn't a size ("Serves 4 to 6", not "9-inch"), and the word after it
  // made plural or singular when it's the last one ("1 pie" doubled is "2 pies").
  return words.replace(
    /(?<![\d./x×-])(\d+)(?:(\s*(?:to|-|–)\s*)(\d+))?(?![\d./x×]|[-‐‑]?\s*(?:inch|in\b|"))(?:(\s+\p{Ll}+)(?=\s*(?:[,.;(]|$)))?/u,
    (_whole, low: string, joiner?: string, high?: string, after?: string) => {
      const top = high ? Number(high) * factor : null;
      const shown = `${countText(Number(low) * factor)}${top === null ? "" : `${joiner}${countText(top)}`}`;
      if (!after) return shown;
      const many = readsAsMany(shownNumber(shown));
      const item = after.trimStart();
      return `${shown}${after.slice(0, after.length - item.length)}${numberedItem(item, many)}`;
    },
  );
}

/** What a factor is called: "Doubled", "Halved", "1½×", "about 1¾×" (spec.md F2). */
export function factorName(factor: number): string {
  return factorText(factor);
}

/** Every unit the reader knows, for tests. */
export const KNOWN_UNITS = UNITS.map((u) => u.name);
