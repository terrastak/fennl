import type { ParsedIngredient } from "./recipe";

/**
 * The ingredient reader (phase E2): how an ingredient line is understood, for scaling and
 * converting (Stage F). "1 ½ cups (190 g) flour, sifted" is 1½ cups, also 190 g, of flour,
 * sifted. The line's text stays the master copy (CLAUDE.md, "Data model rules"): this only
 * reads it, and a misread is fixed by editing the text.
 *
 * Every amount found is recorded with where it is in the line, so scaling can change the
 * numbers in place and a weight in parentheses never contradicts the main amount (spec.md F1).
 */

// ---------------------------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------------------------

export type UnitKind = "volume" | "weight" | "count" | "imprecise" | "length";

export interface Unit {
  /** Standard name, singular: "tablespoon". */
  name: string;
  kind: UnitKind;
  /** For volume, millilitres in one; for weight, grams in one; for "dozen", 12. */
  base: number | null;
  /** Ways of writing it, matched without regard to case. */
  words: string[];
  /** Ways of writing it where case matters ("t" is a teaspoon, "T" a tablespoon). */
  exact?: string[];
}

export const UNITS: readonly Unit[] = [
  {
    name: "teaspoon",
    kind: "volume",
    base: 4.92892,
    words: [
      "teaspoonsful",
      "teaspoonfuls",
      "teaspoonful",
      "teaspoons",
      "teaspoon",
      "teasp",
      "teas",
      "tspns",
      "tspn",
      "tsps",
      "tsp",
    ],
    exact: ["t", "ts"],
  },
  {
    name: "tablespoon",
    kind: "volume",
    base: 14.7868,
    words: [
      "tablespoonsful",
      "tablespoonfuls",
      "tablespoonful",
      "tablespoons",
      "tablespoon",
      "tbspns",
      "tbspn",
      "tblsp",
      "tbsps",
      "tbsp",
      "tbls",
      "tbl",
      "tbs",
    ],
    exact: ["T", "Tb", "TB", "tb"],
  },
  {
    name: "cup",
    kind: "volume",
    base: 236.588,
    words: ["cupfuls", "cupsful", "cupful", "cups", "cup", "c"],
  },
  {
    name: "fluid ounce",
    kind: "volume",
    base: 29.5735,
    words: ["fluid ounces", "fluid ounce", "fl. oz", "fl.oz", "fl oz", "floz"],
  },
  { name: "pint", kind: "volume", base: 473.176, words: ["pints", "pint", "pts", "pt"] },
  { name: "quart", kind: "volume", base: 946.353, words: ["quarts", "quart", "qts", "qt"] },
  { name: "gallon", kind: "volume", base: 3785.41, words: ["gallons", "gallon", "gal"] },
  {
    name: "milliliter",
    kind: "volume",
    base: 1,
    words: ["milliliters", "milliliter", "millilitres", "millilitre", "mls", "ml"],
  },
  {
    name: "centiliter",
    kind: "volume",
    base: 10,
    words: ["centiliters", "centiliter", "centilitres", "centilitre", "cl"],
  },
  {
    name: "deciliter",
    kind: "volume",
    base: 100,
    words: ["deciliters", "deciliter", "decilitres", "decilitre", "dl"],
  },
  {
    name: "liter",
    kind: "volume",
    base: 1000,
    words: ["liters", "liter", "litres", "litre", "ltr", "l"],
  },
  { name: "ounce", kind: "weight", base: 28.3495, words: ["ounces", "ounce", "oz"] },
  { name: "pound", kind: "weight", base: 453.592, words: ["pounds", "pound", "lbs", "lb", "#"] },
  {
    name: "milligram",
    kind: "weight",
    base: 0.001,
    words: ["milligrams", "milligram", "milligrammes", "milligramme", "mg"],
  },
  {
    name: "kilogram",
    kind: "weight",
    base: 1000,
    words: ["kilograms", "kilogram", "kilogrammes", "kilogramme", "kilos", "kilo", "kgs", "kg"],
  },
  {
    name: "gram",
    kind: "weight",
    base: 1,
    words: ["grams", "gram", "grammes", "gramme", "gms", "gm", "gr", "g"],
  },
  { name: "dozen", kind: "count", base: 12, words: ["dozen", "doz"] },
  { name: "can", kind: "count", base: null, words: ["cans", "can", "tins", "tin"] },
  { name: "jar", kind: "count", base: null, words: ["jars", "jar"] },
  { name: "bottle", kind: "count", base: null, words: ["bottles", "bottle", "btls", "btl"] },
  {
    name: "package",
    kind: "count",
    base: null,
    words: [
      "packages",
      "package",
      "packets",
      "packet",
      "pkgs",
      "pkg",
      "pkts",
      "pkt",
      "packs",
      "pack",
      "pks",
      "pk",
    ],
  },
  { name: "box", kind: "count", base: null, words: ["boxes", "box"] },
  { name: "bag", kind: "count", base: null, words: ["bags", "bag"] },
  {
    name: "envelope",
    kind: "count",
    base: null,
    words: ["envelopes", "envelope", "sachets", "sachet", "envs", "env"],
  },
  { name: "stick", kind: "count", base: null, words: ["sticks", "stick"] },
  { name: "clove", kind: "count", base: null, words: ["cloves", "clove"] },
  { name: "slice", kind: "count", base: null, words: ["slices", "slice"] },
  { name: "piece", kind: "count", base: null, words: ["pieces", "piece", "pcs", "pc"] },
  { name: "bunch", kind: "count", base: null, words: ["bunches", "bunch"] },
  { name: "sprig", kind: "count", base: null, words: ["sprigs", "sprig"] },
  { name: "head", kind: "count", base: null, words: ["heads", "head"] },
  { name: "stalk", kind: "count", base: null, words: ["stalks", "stalk", "ribs", "rib"] },
  { name: "sheet", kind: "count", base: null, words: ["sheets", "sheet"] },
  { name: "tub", kind: "count", base: null, words: ["tubs", "tub"] },
  { name: "container", kind: "count", base: null, words: ["containers", "container"] },
  { name: "carton", kind: "count", base: null, words: ["cartons", "carton", "ctns", "ctn"] },
  { name: "block", kind: "count", base: null, words: ["blocks", "block"] },
  { name: "bar", kind: "count", base: null, words: ["bars", "bar"] },
  { name: "loaf", kind: "count", base: null, words: ["loaves", "loaf"] },
  { name: "ear", kind: "count", base: null, words: ["ears", "ear"] },
  { name: "fillet", kind: "count", base: null, words: ["fillets", "fillet"] },
  { name: "cube", kind: "count", base: null, words: ["cubes", "cube"] },
  { name: "drop", kind: "count", base: null, words: ["drops", "drop"] },
  // U28: measures older, British and handwritten recipes use. "sq" and "square" only before
  // chocolate ("2 sq. chocolate"; see readAmount), so "17 square crackers" stays a count.
  { name: "square", kind: "count", base: null, words: ["squares", "square", "sq"] },
  { name: "sleeve", kind: "count", base: null, words: ["sleeves", "sleeve"] },
  { name: "rasher", kind: "count", base: null, words: ["rashers", "rasher"] },
  { name: "punnet", kind: "count", base: null, words: ["punnets", "punnet"] },
  { name: "bulb", kind: "count", base: null, words: ["bulbs", "bulb"] },
  { name: "pouch", kind: "count", base: null, words: ["pouches", "pouch"] },
  { name: "scoop", kind: "count", base: null, words: ["scoops", "scoop"] },
  // Spoons and cups of older recipes, whose size varied by country and era: they scale but are
  // never converted (no base).
  {
    name: "dessertspoon",
    kind: "volume",
    base: null,
    words: [
      "dessertspoonfuls",
      "dessertspoonful",
      "dessertspoons",
      "dessertspoon",
      "dsps",
      "dssp",
      "dsp",
    ],
  },
  {
    name: "teacup",
    kind: "volume",
    base: null,
    words: ["teacupfuls", "teacupful", "teacups", "teacup"],
  },
  { name: "coffee cup", kind: "volume", base: null, words: ["coffee cups", "coffee cup"] },
  { name: "gill", kind: "volume", base: null, words: ["gills", "gill"] },
  { name: "wineglass", kind: "volume", base: null, words: ["wineglasses", "wineglass"] },
  { name: "saltspoon", kind: "volume", base: null, words: ["saltspoons", "saltspoon"] },
  // U28 (owner's choice 2026-11-29: "if a baker would know what it means, Fennl knows"): a
  // spoonful, a mugful, a glass of: the amount's measure, though its size isn't known. They scale
  // ("2 spoonfuls") but never convert. A mug or a glass only with "of" after it ("1 glass of
  // wine"), so "1 glass baking dish" stays a dish.
  {
    name: "spoonful",
    kind: "volume",
    base: null,
    words: ["spoonfuls", "spoonsful", "spoonful"],
  },
  { name: "mug", kind: "volume", base: null, words: ["mugfuls", "mugful", "mugs", "mug"] },
  {
    name: "glass",
    kind: "volume",
    base: null,
    words: ["glassfuls", "glassful", "glasses", "glass"],
  },
  { name: "pinch", kind: "imprecise", base: null, words: ["pinches", "pinch"] },
  { name: "dash", kind: "imprecise", base: null, words: ["dashes", "dash", "dashfuls", "dashful"] },
  { name: "splash", kind: "imprecise", base: null, words: ["splashes", "splash"] },
  { name: "handful", kind: "imprecise", base: null, words: ["handfuls", "handful"] },
  { name: "drizzle", kind: "imprecise", base: null, words: ["drizzles", "drizzle"] },
  { name: "knob", kind: "imprecise", base: null, words: ["knobs", "knob"] },
  {
    name: "smidgen",
    kind: "imprecise",
    base: null,
    words: ["smidgens", "smidgen", "smidges", "smidge"],
  },
  { name: "dollop", kind: "imprecise", base: null, words: ["dollops", "dollop"] },
  { name: "squeeze", kind: "imprecise", base: null, words: ["squeezes", "squeeze"] },
  { name: "glug", kind: "imprecise", base: null, words: ["glugs", "glug"] },
  {
    name: "sprinkle",
    kind: "imprecise",
    base: null,
    words: ["sprinklings", "sprinkling", "sprinkles", "sprinkle"],
  },
  { name: "pat", kind: "imprecise", base: null, words: ["pats", "pat"] },
  { name: "shot", kind: "imprecise", base: null, words: ["shots", "shot"] },
  { name: "jigger", kind: "imprecise", base: null, words: ["jiggers", "jigger"] },
  { name: "nub", kind: "imprecise", base: null, words: ["nubs", "nub"] },
  // A ladle is mostly a pace in a method ("add the stock a ladle at a time"): a number of them
  // scales on an ingredient line, as a handful does.
  {
    name: "ladle",
    kind: "imprecise",
    base: null,
    words: ["ladlefuls", "ladleful", "ladles", "ladle"],
  },
  { name: "slosh", kind: "imprecise", base: null, words: ["sloshes", "slosh"] },
  { name: "shake", kind: "imprecise", base: null, words: ["shakes", "shake"] },
  { name: "fistful", kind: "imprecise", base: null, words: ["fistfuls", "fistful"] },
  { name: "inch", kind: "length", base: null, words: ["inches", "inch", "in", '"'] },
  {
    name: "centimeter",
    kind: "length",
    base: null,
    words: ["centimeters", "centimeter", "centimetres", "centimetre", "cm"],
  },
];

/** A unit by its standard name. */
export const unitNamed = (name: string): Unit | undefined => UNITS.find((u) => u.name === name);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Longest spellings first, so "fl oz" wins over "fl" and "tbsp" over "t". A unit ends at a
// word boundary (so "can" isn't the start of "candied"), with an optional full stop.
const spellings = UNITS.flatMap((u) => [
  ...u.words.map((w) => ({ w, unit: u, exact: false })),
  ...(u.exact ?? []).map((w) => ({ w, unit: u, exact: true })),
]).sort((a, b) => b.w.length - a.w.length);

const END = String.raw`(?![\p{L}\p{N}])\.?`;
const UNIT_RE = new RegExp(
  `(${spellings
    .filter((s) => !s.exact)
    .map((s) => escapeRe(s.w))
    .join("|")})${END}`,
  "iuy",
);
const UNIT_EXACT_RE = new RegExp(
  `(${spellings
    .filter((s) => s.exact)
    .map((s) => escapeRe(s.w))
    .join("|")})${END}`,
  "uy",
);

/** A unit written at `at`, or null. */
function readUnit(text: string, at: number): { unit: Unit; end: number } | null {
  for (const re of [UNIT_EXACT_RE, UNIT_RE]) {
    re.lastIndex = at;
    const m = re.exec(text);
    if (!m) continue;
    const written = (m[1] ?? "").toLowerCase();
    const found = spellings.find((s) => (s.exact ? s.w === m[1] : s.w.toLowerCase() === written));
    if (found) return { unit: found.unit, end: at + m[0].length };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------------------------

const VULGAR: Record<string, number> = {
  "¼": 1 / 4,
  "½": 1 / 2,
  "¾": 3 / 4,
  "⅐": 1 / 7,
  "⅑": 1 / 9,
  "⅒": 1 / 10,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "⅕": 1 / 5,
  "⅖": 2 / 5,
  "⅗": 3 / 5,
  "⅘": 4 / 5,
  "⅙": 1 / 6,
  "⅚": 5 / 6,
  "⅛": 1 / 8,
  "⅜": 3 / 8,
  "⅝": 5 / 8,
  "⅞": 7 / 8,
};
const V = Object.keys(VULGAR).join("");

const WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  half: 0.5,
  quarter: 0.25,
  a: 1,
  an: 1,
};
const NUMBER_WORDS = Object.keys(WORDS)
  .sort((a, b) => b.length - a.length)
  .join("|");

/** Small raised and lowered digits, as in "1¹⁄₂". */
const SMALL_DIGITS: Record<string, string> = Object.fromEntries(
  [..."⁰¹²³⁴⁵⁶⁷⁸⁹"]
    .map((c, i) => [c, String(i)])
    .concat([..."₀₁₂₃₄₅₆₇₈₉"].map((c, i) => [c, String(i)])),
);
const smallDigits = (s: string) => [...s].map((c) => SMALL_DIGITS[c] ?? c).join("");

// Mixed numbers: "1 1/2", "1-1/2", "1 and 1/2", "1 & 1/2", "1½", "1 ½", "1-½", "1¹⁄₂". Then a fraction "1/2" or
// "1⁄2", a lone "½", "1,000", a decimal "1.5" (or "1,5" before a unit), a whole number, or a
// number word ("twenty-five", "one").
const NUMBER_RE = new RegExp(
  [
    String.raw`(?<whole>\d+)(?:\s+and\s+|\s*&\s*|\s*[-‐‑]\s*|\s+)(?<num>\d+)\s*[/⁄]\s*(?<den>\d+)`,
    `(?<whole2>\\d+)\\s*(?:[-‐‑]\\s*)?(?<vulgar>[${V}])`,
    String.raw`(?:(?<swhole>\d+)\s*)?(?<snum>[⁰¹²³⁴-⁹]+)⁄(?<sden>[₀-₉]+)`,
    String.raw`(?<fnum>\d+)\s*[/⁄]\s*(?<fden>\d+)`,
    `(?<lone>[${V}])`,
    String.raw`(?<thousands>\d{1,3}(?:,\d{3})+)(?![\d,])`,
    String.raw`(?<decimal>\d*\.\d+|\d+,\d{1,2}(?=\s*\p{L}))`,
    String.raw`(?<int>\d+)`,
    String.raw`(?<compound>(?:twenty|thirty|forty|fifty)[-‐‑](?:one|two|three|four|five|six|seven|eight|nine))(?![\p{L}\p{N}])`,
    `(?<word>${NUMBER_WORDS})(?![\\p{L}\\p{N}])`,
  ].join("|"),
  "iuy",
);

// Fractions in words: "a quarter", "one-half", "a third", "two-thirds", "three quarters".
const FRACTION_WORDS =
  /(?:(?<lead>a|an|one)[\s‐‑-]+)?(?<frac>half|third|quarter|fourth|sixth|eighth)(?![\p{L}])|(?<many>two|three|five|seven)[\s‐‑-]+(?<fracs>thirds|quarters|fourths|eighths)(?![\p{L}])/iuy;
const FRACTION_VALUE: Record<string, number> = {
  half: 1 / 2,
  third: 1 / 3,
  quarter: 1 / 4,
  fourth: 1 / 4,
  sixth: 1 / 6,
  eighth: 1 / 8,
  thirds: 1 / 3,
  quarters: 1 / 4,
  fourths: 1 / 4,
  eighths: 1 / 8,
};
const MANY: Record<string, number> = { two: 2, three: 3, five: 5, seven: 7 };

interface Num {
  value: number;
  start: number;
  end: number;
  word: boolean;
}

/** "half-and-half", the dairy, isn't half of anything. */
const HALF_AND_HALF = /^[\s‐‑-]+(?:and|&|n)[\s‐‑-]+half/iu;

/** A number written at `at`, or null. */
function readNumber(text: string, at: number): Num | null {
  FRACTION_WORDS.lastIndex = at;
  const f = FRACTION_WORDS.exec(text);
  // "two thirds", "three eighths": only fractions a recipe uses (not "two quarters").
  const many = f?.groups?.many?.toLowerCase();
  const fracs = f?.groups?.fracs?.toLowerCase();
  const usable =
    !many ||
    (many === "two" && fracs === "thirds") ||
    (many === "three" && fracs !== "thirds") ||
    ((many === "five" || many === "seven") && fracs === "eighths");
  if (f?.groups && usable && (f.groups.lead || many || f.groups.frac !== "half")) {
    const g = f.groups;
    const value = many
      ? (MANY[many] ?? 0) * (FRACTION_VALUE[fracs ?? ""] ?? 0)
      : (FRACTION_VALUE[(g.frac ?? "").toLowerCase()] ?? 0);
    let end = at + f[0].length;
    if (HALF_AND_HALF.test(text.slice(end))) return null;
    // "a third of a cup", "three-quarters of a cup".
    const ofA = /^\s+of\s+(?:a|an)(?![\p{L}\p{N}])/iu.exec(text.slice(end));
    if (ofA) end += ofA[0].length;
    return { value, start: at, end, word: true };
  }
  NUMBER_RE.lastIndex = at;
  const m = NUMBER_RE.exec(text);
  if (!m?.groups) return null;
  const g = m.groups;
  let value: number | null = null;
  if (g.whole !== undefined) {
    const num = Number(g.num);
    const den = Number(g.den);
    // "1-2/3" is one and two thirds, but "1 3/2" isn't a mixed number.
    if (den > 0 && num < den) value = Number(g.whole) + num / den;
    else {
      // Read just the whole number; what follows is read on its own.
      return { value: Number(g.whole), start: at, end: at + (g.whole?.length ?? 0), word: false };
    }
  } else if (g.whole2 !== undefined) value = Number(g.whole2) + (VULGAR[g.vulgar ?? ""] ?? 0);
  else if (g.snum !== undefined) {
    const den = Number(smallDigits(g.sden ?? ""));
    if (!den) return null;
    value = Number(g.swhole ?? 0) + Number(smallDigits(g.snum)) / den;
  } else if (g.fnum !== undefined) {
    const den = Number(g.fden);
    if (den === 0) return null;
    value = Number(g.fnum) / den;
  } else if (g.lone !== undefined) value = VULGAR[g.lone] ?? null;
  else if (g.thousands !== undefined) value = Number(g.thousands.replace(/,/g, ""));
  else if (g.decimal !== undefined) value = Number(g.decimal.replace(",", "."));
  else if (g.int !== undefined) value = Number(g.int);
  else if (g.compound !== undefined) {
    const [tens, ones] = g.compound.toLowerCase().split(/[-‐‑]/u);
    value = (WORDS[tens ?? ""] ?? 0) + (WORDS[ones ?? ""] ?? 0);
  } else if (g.word !== undefined) {
    if (/^half$/i.test(g.word) && HALF_AND_HALF.test(text.slice(at + m[0].length))) return null;
    value = WORDS[g.word.toLowerCase()] ?? null;
  }
  if (value === null || !Number.isFinite(value)) return null;
  const word = g.word !== undefined || g.compound !== undefined;
  return { value, start: at, end: at + m[0].length, word };
}

const skipSpaces = (text: string, at: number) => {
  let i = at;
  while (i < text.length && /\s/u.test(text[i] ?? "")) i++;
  return i;
};

/** Words that can stand between "a" and a unit, or a number and its unit ("1 heaping cup"). */
const BETWEEN_WORDS =
  "heaping|heaped|rounded|level|scant|generous|good|full|big|large|small|medium|lg|med|sm|lge|fat|packed|lightly|firmly|loosely|slightly|well|very|extra|standard|regular|healthy";
const BETWEEN = new RegExp(`^(?:${BETWEEN_WORDS})(?![\\p{L}])\\.?`, "iu");

/** A number or a range ("2-3", "2 to 3", "2 or 3", "1/2–3/4") at `at`. */
function readQuantity(
  text: string,
  at: number,
): { low: number; high: number | null; start: number; end: number; word: boolean } | null {
  const first = readNumber(text, at);
  if (!first) return null;
  // "a few", "a little", "a bit": no number.
  if (first.word && /^(?:a|an)$/i.test(text.slice(first.start, first.end))) {
    const next = text.slice(skipSpaces(text, first.end));
    if (/^(?:few|little|bit|touch)\b/i.test(next)) return null;
    if (/^couple\b/i.test(next)) {
      const end = skipSpaces(text, first.end) + "couple".length;
      const of = /^\s+of\b/i.exec(text.slice(end));
      return {
        low: 2,
        high: null,
        start: first.start,
        end: end + (of ? of[0].length : 0),
        word: true,
      };
    }
  }
  // "half a cup", "half an onion".
  let end = first.end;
  let low = first.value;
  // "half a cup", "1/2 an onion", "3/4 of a cup". "1/3 of an orange" keeps "of an" with the orange.
  if ((first.word && first.value === 0.5) || (!first.word && first.value < 1)) {
    const article = /^\s+(?:of\s+)?(?:a|an)(?![\p{L}\p{N}])/iu.exec(text.slice(end));
    const of = !!article && /^\s+of/iu.test(article[0]);
    const unitNext =
      !!article && readUnit(text, skipSpaces(text, end + article[0].length)) !== null;
    if (article && (!of || (!first.word && unitNext))) end += article[0].length;
  }
  // "one and a half cups", "1 and a half cups", "two and one-half cups", "one-and-a-half cups".
  if (Number.isInteger(first.value) && !/^(?:a|an)$/i.test(text.slice(first.start, first.end))) {
    const and =
      /^(?:\s+|[\s‐‑-]*[‐‑-][\s‐‑-]*)and[\s‐‑-]+(?:a|one)[\s‐‑-]+(half|third|quarter)(?![\p{L}])/iu.exec(
        text.slice(end),
      );
    if (and) {
      low += FRACTION_VALUE[(and[1] ?? "").toLowerCase()] ?? 0;
      end += and[0].length;
    }
  }
  // "2-3", "2 to 3", "2 or 3", and in sizes "4- to 5-pound", "12-to-14-pound".
  const range = /^\s*(?:[-‐‑]\s*to\s*[-‐‑]?|[-‐‑–—]|to\s*[-‐‑]?|or)\s*/iu.exec(text.slice(end));
  if (range) {
    const second = readNumber(text, end + range[0].length);
    // "a half to one cup", but not "½ cup or a handful".
    const a = second?.word && /^an?$/iu.test(text.slice(second.start, second.end));
    if (second && second.value > low && !a) {
      return {
        low,
        high: second.value,
        start: first.start,
        end: second.end,
        word: false,
      };
    }
  }
  return { low, high: null, start: first.start, end, word: first.word };
}

/** Degrees, as in "70 degrees F" or "350°": not an amount. */
const TEMPERATURE = /^\s*(?:[°º˚℃℉]|degrees?\b|deg\b)/iu;

// ---------------------------------------------------------------------------------------------
// Amounts
// ---------------------------------------------------------------------------------------------

export type AmountRole =
  /** The amount of the ingredient. */
  | "main"
  /** The same amount another way: "1 cup (240 ml)", "1 cup / 240 ml". */
  | "alternate"
  /** The size of each: "1 (14-ounce) can", "2 x 400 g tins". */
  | "size"
  /** Any other amount on the line, in a note or an alternative ("or 1 teaspoon extract"). */
  | "other";

export interface IngredientAmount {
  low: number;
  /** For a range ("2-3"), the top of it. */
  high: number | null;
  /** Standard unit name (UNITS), or null for a plain count ("2 eggs"). */
  unit: string | null;
  role: AmountRole;
  /** "about", "approximately": not exact. */
  approximate: boolean;
  /** Where it's written in the line, number and unit: text.slice(start, end). */
  start: number;
  end: number;
  /**
   * Words written between the number and its unit, "heaping" in "1 heaping tablespoon" (U28):
   * where they are in the line. Scaling keeps them as written.
   */
  between?: { start: number; end: number };
  /**
   * The two amounts joined into this one, "1 cup" and "1 tablespoon" in "1 cup plus 1
   * tablespoon", so scaling can write them apart when one unit can't say it exactly.
   */
  parts?: { low: number; unit: string; start: number; end: number }[];
  /**
   * Where the unit this amount shares is written, when it isn't written with it (U28, owner's
   * choice 2026-11-29): the "2" and "1" in "3 Tbsp butter, divided (2 for the pan, 1 for the
   * crust)" are tablespoons, the main amount's; the "1 1/2" in "1 1/2 and 1/2 cups" is cups.
   * Scaling writes the unit only when the amount it shares it with is shown in another unit.
   */
  unitFrom?: { start: number; end: number };
}

interface Amount extends Omit<IngredientAmount, "role"> {
  unitKind: UnitKind | null;
  /** Where the unit is written. */
  unitAt?: { start: number; end: number };
}

/** "about 2 cups", "just under 1 cup": not exact. */
export const APPROX =
  /^(?:about|approximately|approx\.?|around|roughly|nearly|almost|just\s+(?:under|over)|(?:a\s+(?:little|bit)|slightly)\s+(?:under|over|less\s+than|more\s+than)|~)\s*/iu;

/** Metric units: a US amount and a metric one written together are the same amount twice. */
const METRIC_UNITS = new Set([
  "milliliter",
  "centiliter",
  "deciliter",
  "liter",
  "milligram",
  "gram",
  "kilogram",
]);

/** "a good amount", "a generous splash": these describe, they don't count. */
const VAGUE_AFTER_A = /^(?:good|generous|healthy|heaping|heaped|scant)$/iu;

/**
 * A quantity with its unit at `at`: "1 ½ cups", "1 pound 4 ounces", "8-oz", "a pinch", "1 heaping
 * tablespoon", "a cup and a half". The unit may be joined by a hyphen ("28-ounce"). With
 * `needUnit`, a number alone doesn't count. `join` reads a second amount joined to it ("1 pound 4
 * ounces", "92g to 138g"); that second one is read without joining, so a long chain stays quick.
 */
function readAmount(text: string, at: number, needUnit = false, join = true): Amount | null {
  let i = at;
  let approximate = false;
  const approx = APPROX.exec(text.slice(i));
  if (approx) {
    approximate = true;
    i += approx[0].length;
  }
  const q = readQuantity(text, i);
  if (!q) return null;
  if (TEMPERATURE.test(text.slice(q.end))) return null;
  let end = q.end;
  const article = q.word && /^(?:a|an)$/iu.test(text.slice(q.start, q.end));

  // Words between the number and its unit: "1 heaping tablespoon", "2 large cloves", "a scant
  // teaspoon". Only before a unit spelled out ("1 large c" isn't a cup).
  let between: { start: number; end: number } | undefined;
  let u: { unit: Unit; end: number } | null = null;
  let unitStart = end;
  {
    let j = end;
    let first = -1;
    let last = -1;
    let vague = false;
    for (let n = 0; n < 3; n++) {
      const space = /^\s+/u.exec(text.slice(j))?.[0] ?? "";
      const w = space ? BETWEEN.exec(text.slice(j + space.length)) : null;
      if (!w) break;
      if (first < 0) first = j + space.length;
      if (VAGUE_AFTER_A.test(w[0].replace(/\.$/, ""))) vague = true;
      j += space.length + w[0].length;
      last = j;
    }
    if (first >= 0) {
      const space = /^\s+/u.exec(text.slice(last))?.[0] ?? "";
      const found = space ? readUnit(text, last + space.length) : null;
      const written = found ? text.slice(last + space.length, found.end).replace(/\.$/, "") : "";
      if (
        found &&
        found.unit.kind !== "length" &&
        written.length >= 2 &&
        !(found.unit.exact ?? []).includes(written)
      ) {
        between = { start: first, end: last };
        u = found;
        unitStart = last + space.length;
      } else if (article && vague) return null;
    }
  }
  if (!u) {
    const gap = /^(?:\s*[-‐‑]\s*|\s*)/u.exec(text.slice(end))?.[0] ?? "";
    u = gap.length || /^[\p{L}#"]/u.test(text.slice(end)) ? readUnit(text, end + gap.length) : null;
    unitStart = end + gap.length;
  }
  let unit = u?.unit ?? null;
  if (u && unit) {
    const unitEnd = u.end;
    const written = text.slice(unitStart, u.end).replace(/\.$/, "");
    // "180C", "40-46C": degrees Celsius, not cups.
    if (unit.name === "cup" && /^c$/iu.test(written) && Math.max(q.low, q.high ?? 0) >= 20) {
      return null;
    }
    // "2 sq. chocolate", "1 square chocolate": a square only of chocolate ("17 square crackers").
    if (
      unit.name === "square" &&
      written.toLowerCase() !== "squares" &&
      !/^\s*(?:of\s+)?(?:[\p{L}'-]+\s+){0,3}?choc/iu.test(text.slice(u.end))
    ) {
      unit = null;
      u = null;
    }
    // "1 glass of wine", "2 mugs of stock": a glass or a mug only of something ("1 glass baking
    // dish" is a dish). "1 glassful" says it on its own.
    const after = text.slice(unitEnd);
    if (
      unit &&
      (unit.name === "glass" || unit.name === "mug") &&
      !/ful/iu.test(written) &&
      !/^\s+of\b/iu.test(after)
    ) {
      unit = null;
      u = null;
    }
    // "1 1/2 in the sauce", "2 in a bowl": "in" is the word, not inches ("1 in. piece" is).
    if (unit?.name === "inch" && /^in$/iu.test(written) && inIsWord(after)) {
      unit = null;
      u = null;
    }
  }
  if (u) end = u.end;
  else if (needUnit) return null;
  let low = q.low;
  const high = q.high;
  // "A pinch", "a dash": no number to scale (low 0; readIngredient keeps just the unit).
  if (unit?.kind === "imprecise" && q.word) {
    return {
      low: 0,
      high: null,
      unit: unit.name,
      unitKind: unit.kind,
      approximate,
      start: at,
      end,
      ...(between ? { between } : {}),
    };
  }
  // "a cup and a half", "a dozen and a half", "a pound and a quarter".
  if (unit && high === null && Number.isInteger(low)) {
    const part = /^\s+and\s+a\s+(half|quarter|third)(?![\p{L}\p{N}])(?![\s‐‑-]+and)/iu.exec(
      text.slice(end),
    );
    if (part) {
      low += FRACTION_VALUE[(part[1] ?? "").toLowerCase()] ?? 0;
      end += part[0].length;
    }
  }
  // "92g to 138g", "8 oz - 10 oz": a range with its unit at both ends.
  let top = high;
  if (unit && top === null && join) {
    const to = /^\s*(?:to|[-‐‑–—])\s*/iu.exec(text.slice(end));
    const more = to ? readAmount(text, end + to[0].length, true, false) : null;
    if (more && more.unit === unit.name && more.high === null && more.low > low) {
      top = more.low;
      end = more.end;
    }
  }
  // "1 pound 4 ounces", "1 cup plus 2 tablespoons", "1 cup + ¼ cup", "1 pound, 4 ounces": one
  // amount, in the first unit. Only a smaller (or the same) unit of the same kind and system
  // counts: "1 cup 240 ml" is the same amount twice. "1 cup minus 1 tablespoon" stays two amounts,
  // so both scale exactly ("2 cups minus 2 tablespoons") rather than round to one.
  let parts: IngredientAmount["parts"];
  if (
    unit &&
    (unit.kind === "weight" || unit.kind === "volume") &&
    top === null &&
    unit.base &&
    join
  ) {
    const joiner = /^\s*(?:(\+|plus\b|and\b)|(,))?\s*/iu.exec(text.slice(end));
    const more = joiner ? readAmount(text, end + joiner[0].length, true, false) : null;
    const other = unitNamed(more?.unit ?? "");
    if (joiner && more && other?.base && more.high === null && !more.approximate) {
      const sameKind = more.unitKind === unit.kind && other.base <= unit.base;
      const sameSystem = METRIC_UNITS.has(unit.name) === METRIC_UNITS.has(other.name);
      // "(1/4 cup + 1/4 cup)": two equal parts, not a half cup. "3/4 cup and 1/4 cup": two parts
      // too (U28 part 2), as a divided amount is written; "1 cup and 2 tablespoons" is one.
      const equalParts =
        more.unit === unit.name && (more.low === q.low || /^and$/iu.test(joiner[1] ?? ""));
      const comma =
        joiner[2] === undefined ||
        (unit.name === "pound" && other.name === "ounce") ||
        (unit.name === "kilogram" && other.name === "gram");
      if (sameKind && sameSystem && !equalParts && comma) {
        parts = [
          { low, unit: unit.name, start: at, end },
          { low: more.low, unit: other.name, start: more.start, end: more.end },
        ];
        low += (more.low * other.base) / unit.base;
        end = more.end;
      }
    }
  }
  return {
    low,
    high: top,
    unit: unit?.name ?? null,
    unitKind: unit?.kind ?? null,
    approximate,
    start: at,
    end,
    ...(between ? { between } : {}),
    ...(parts ? { parts } : {}),
    ...(u ? { unitAt: { start: unitStart, end: u.end } } : {}),
  };
}

/** A can's size number before it ("#10 can", "No. 2 can"): a name, not an amount. */
const SIZE_NAME_BEFORE = /(?:#|\bno\.?\s*|\bnumber\s+|\bsize\s+)$/iu;

/** Where an amount written in words may start: "one cup", "half a cup", "a tablespoon". */
const WORD_START = new RegExp(
  `(?:${NUMBER_WORDS}|third|fourth|twenty|thirty|forty|fifty)(?![\\p{L}\\p{N}])`,
  "iuy",
);
/** What makes "a cup" a tool, a size or a pace rather than an amount. */
const TOOL_AFTER =
  /^\s*(?:[-‐‑]|or\s+(?:two|three|more)\b|measur|scoop|sized?\b|glass|jars?\b|bags?\b|bottles?\b|containers?\b|cakes?\b|cookie|ice\s+cream|pans?\b|pots?\b|dish|bowl|saucepan|ramekin|mou?ld|loaf|at\s+a\s+time|[^.;!?]{0,30}?\bat\s+a\s+time\b)/iu;
const TOOL_BEFORE =
  /(?:\b(?:into|onto|back\s+of|the|with|using|use|by|per|fill|fills|each|of|from)|(?<!\b(?:stir|stirring|mix|fold|whisk|beat|add|pour|drizzle|sprinkle|toss|work|knead|blend|swirl|stream)\s)\bin)\s+$/iu;

/** An amount written in words in the middle of a line: "add a cup of water", "one tablespoon". */
function wordAmount(text: string, at: number): Amount | null {
  WORD_START.lastIndex = at;
  if (!WORD_START.test(text)) return null;
  const a = readAmount(text, at, true);
  if (!a?.unitAt || (a.unitKind !== "volume" && a.unitKind !== "weight")) return null;
  // A unit written as one letter ("a c") or with a hyphen ("a quart-size bag") isn't one.
  const written = text.slice(a.unitAt.start, a.unitAt.end).replace(/\.$/, "");
  if (written.length < 3) return null;
  if (TOOL_AFTER.test(text.slice(a.unitAt.end))) return null;
  const article = /^(?:a|an)\s/iu.test(text.slice(at));
  if (article && TOOL_BEFORE.test(text.slice(0, at))) return null;
  return a;
}

/** Units that are packages: what one holds can be written after them ("1 can (14 oz)"). */
const PACKAGES = new Set([
  "can",
  "jar",
  "bottle",
  "package",
  "box",
  "bag",
  "envelope",
  "carton",
  "container",
  "tub",
  "sleeve",
  "pouch",
  "punnet",
]);

const CONTAINER_WORDS =
  "cans?|tins?|jars?|packages?|pkgs?|packets?|pkts?|packs?|bags?|box(?:es)?|bottles?|cartons?|containers?|tubs?|blocks?|sachets?|envelopes?|pouch(?:es)?|loaf|loaves";
const CONTAINER_BEFORE = new RegExp(`(?<![\\p{L}])(?:${CONTAINER_WORDS})\\.?$`, "iu");
const SIZE_ADJECTIVES =
  "muffin|cupcake|mini|standard|jumbo|bundt|tube|springform|baking|roasting|casserole|loaf|cake|pie|tart|glass|plastic|metal|ceramic|heavy|heavy-bottomed|large|small|medium|deep|shallow|nonstick|non-stick|cast-iron|dutch|slow|food|stock|soup|sauce|square|round|rectangular|oval|souffl[eé]|gratin|liquid|dry|measuring|capacity|ovenproof|oven-proof|heatproof|microwave-safe|enameled|zip-top|zip-lock|ziploc|resealable|sealable|airtight|freezer|mason|canning|clean|sterilized";
const PAN_NOUNS =
  "pans?|skillets?|saucepans?|pots?|dish(?:es)?|ramekins?|mou?lds?|bowls?|trays?|cookers?|ovens?|processors?|measures?|measuring\\s+cups?|blenders?|jugs?|pitchers?|casseroles?|(?:muffin|cupcake|bundt|tube|cake|pie|loaf|tart|baking|roasting)\\s+tins?";
const PAN_AFTER = new RegExp(
  `^\\s*(?:(?:${SIZE_ADJECTIVES})\\s+){0,2}(?:${PAN_NOUNS})(?![\\p{L}])`,
  "iu",
);
const CONTAINER_AFTER = new RegExp(
  `^\\s*(?:(?:${SIZE_ADJECTIVES})\\s+){0,2}(?:${CONTAINER_WORDS})(?![\\p{L}])`,
  "iu",
);
const BRACKET_SIZE_BEFORE =
  /(?:\d|\b(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve))\s*[([]\s*(?:about\s+)?$/iu;
const BRACKET_SIZE_AFTER = new RegExp(
  `^\\s*(?:each\\s*)?[)\\]]\\s*(?:(?:${SIZE_ADJECTIVES})\\s+){0,2}(?:${CONTAINER_WORDS})(?![\\p{L}])`,
  "iu",
);

const BRACKET_PAN_AFTER = new RegExp(
  `^\\s*(?:each\\s*)?[)\\]]\\s*(?:(?:${SIZE_ADJECTIVES})\\s+){0,2}(?:${PAN_NOUNS}|glass(?:es)?|jars?|cups)(?![\\p{L}])`,
  "iu",
);

/**
 * What an amount found in the middle of a line is (U28): one package's size ("1 (15-oz) can",
 * "1 x 400 g tin", "an 8-ounce package", "a 2-pound chicken"), a pan's or a tool's size ("a
 * 12-cup muffin tin", "a 2-quart saucepan": not an amount at all), or an amount.
 */
function middleRole(text: string, a: Amount): "size" | "pan" | null {
  const span = text.slice(a.start, a.end);
  const after = text.slice(a.end);
  const before = text.slice(0, a.start);
  if (PAN_AFTER.test(after) && (a.unitKind === "volume" || a.unitKind === "weight")) return "pan";
  if (BRACKET_SIZE_BEFORE.test(before.slice(-30)) && BRACKET_SIZE_AFTER.test(after)) return "size";
  // "Pour into 6 (6 oz) ramekins": each dish's size.
  if (/[([]\s*(?:about\s+)?$/iu.test(before) && BRACKET_PAN_AFTER.test(after)) return "size";
  if (/\b\d+\s*[x×]\s*$/u.test(before)) return "size";
  if (CONTAINER_AFTER.test(after)) return "size";
  // "an 8-ounce steak", "1-cup portions": a size written as one word with what it describes.
  if (/\d\s*[-‐‑]\s*\p{L}/u.test(span) && /^\s+\p{L}/u.test(after) && !/^\s+of\b/iu.test(after)) {
    return "size";
  }
  return null;
}

/**
 * Where a pan's or a tool's size is written ("a 12-cup muffin tin", "a 2-quart saucepan"), which
 * isn't an amount (U28; for shared/readingGaps.ts).
 */
export function panSizes(text: string): { start: number; end: number }[] {
  const found: { start: number; end: number }[] = [];
  NUMBER_STARTS.lastIndex = 0;
  for (let m = NUMBER_STARTS.exec(text); m; m = NUMBER_STARTS.exec(text)) {
    const a = readAmount(text, m.index, true);
    if (a && middleRole(text, a) === "pan") found.push({ start: a.start, end: a.end });
    NUMBER_STARTS.lastIndex = a ? Math.max(a.end, m.index + 1) : m.index + 1;
  }
  return found;
}

/** Every amount written anywhere in `text` from `from` to `to`, as "other" amounts. */
function amountsIn(text: string, from: number, to: number, words = true): IngredientAmount[] {
  const found: IngredientAmount[] = [];
  // Only where a number or a number word starts a word.
  const starts = words ? NUMBER_OR_WORD_STARTS : NUMBER_STARTS;
  starts.lastIndex = from;
  for (let m = starts.exec(text); m && m.index < to; m = starts.exec(text)) {
    const i = m.index;
    let a: Amount | null = null;
    if (/[\d¼-¾⅐-⅞⁰¹²³⁴-⁹]/u.test(text[i] ?? "")) {
      if (!SIZE_NAME_BEFORE.test(text.slice(Math.max(0, i - 8), i))) a = readAmount(text, i, true);
    } else {
      a = wordAmount(text, i);
    }
    // "a pinch" in the middle of a line has no number to scale.
    if (a && a.end <= to && !(a.unitKind === "imprecise" && a.low === 0)) {
      const role = middleRole(text, a);
      if (role !== "pan") found.push(toAmount(a, role ?? "other"));
      starts.lastIndex = a.end;
    } else {
      starts.lastIndex = i + 1;
    }
  }
  return found;
}

const NUMBER_STARTS = /(?<![\p{L}\p{N}])[\d¼-¾⅐-⅞⁰¹²³⁴-⁹]/gu;
// A word only where a word starts, not after a hyphen ("one-and-a-half" is read from "one").
const NUMBER_OR_WORD_STARTS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:[\\d¼-¾⅐-⅞⁰¹²³⁴-⁹]|(?<![‐‑-])(?:${NUMBER_WORDS}|third|fourth)(?![\\p{L}\\p{N}]))`,
  "giu",
);

/**
 * Every amount with a unit written in `text` ("Chop 1/4 C walnuts", "add a cup of water"), in
 * order. One package's size ("1 (15-oz) can") is a "size"; a pan's ("a 12-cup muffin tin") isn't
 * an amount.
 */
export const amountsWithin = (
  text: string,
  options: { words?: boolean } = {},
): IngredientAmount[] => amountsIn(text, 0, text.length, options.words ?? true);

const toAmount = (a: Amount, role: AmountRole): IngredientAmount => ({
  low: a.low,
  high: a.high,
  unit: a.unit,
  role,
  approximate: a.approximate,
  start: a.start,
  end: a.end,
  ...(a.between ? { between: a.between } : {}),
  ...(a.parts ? { parts: a.parts } : {}),
});

// ---------------------------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------------------------

const clean = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:‐‑-]+|[\s,;:*]+$/gu, "")
    .trim();

/** The text inside a parenthesis that opens at `at`, and where it closes. */
function paren(text: string, at: number): { inner: number; close: number } | null {
  if (text[at] !== "(" && text[at] !== "[") return null;
  const closing = text[at] === "(" ? ")" : "]";
  const close = text.indexOf(closing, at + 1);
  return close === -1 ? null : { inner: at + 1, close };
}

/**
 * A number at the start of a name, not an amount (U28): "7-Up", "2% milk", "5-spice", "10X
 * sugar", "12-grain bread", "80/20 ground beef".
 */
function isName(text: string, a: Amount): boolean {
  if (a.unit) return false;
  const span = text.slice(a.start, a.end);
  if (/^\d{2,}\s*\/\s*\d{2,}$/u.test(span.trim())) return true;
  return /^(?:\s*(?:%|percent\b)|[-‐‑]?\s*up\b|[-‐‑\s]?(?:spice|grain|bean)\b|x(?=\s+\p{L}))/iu.test(
    text.slice(a.end),
  );
}

/** Numbers that are part of a name ("2% milk", "V8", "00 flour"), taken out to see what's left. */
const NAME_NUMBERS =
  /\d+(?:\.\d+)?\s*(?:%|percent\b)|\b\d{2,}\s*\/\s*\d{2,}\b|\b\d+[-‐‑\s]?(?:up|spice|grain|bean)\b|\b\d+x\b|\b0+\b|\p{L}[-‐‑]?\d+[\p{L}\d]*|\b\d+(?:st|nd|rd|th)\b|\b\d+[-‐‑]\p{L}+/giu;

/** Imprecise units a line may start with, no number: "Pinch of salt", "Dash hot sauce". */
const BARE_IMPRECISE = new Set([
  "pinch",
  "dash",
  "splash",
  "handful",
  "drizzle",
  "knob",
  "smidgen",
]);

/** "a few drops", "small handful", "a large pinch": a unit with no number to scale. */
const VAGUE =
  /^(?:(?:an?|some)\s+)?(?:(?:few|good|generous|healthy|large|big|small|little|tiny|scant|heaping|heaped)\s+){0,2}/iu;

/** "Juice of 1 lemon", "Finely grated zest of 2 limes", "Seeds from 1 vanilla bean". */
const JUICE_OF =
  /^(?:[\p{L}'-]+\s+){0,3}?(?:juice|zest|peel|rind|seeds?|segments?|flesh|pulp|pith)(?:\s*(?:and|&|\+)\s*(?:fresh\s+|grated\s+)?(?:juice|zest|peel|rind))?(?:\s+(?:scraped|squeezed|grated|removed|taken|zested))?\s+(?:of|from)\s+/iu;

/** Words a count can be followed by in "Onion, 1 large, diced", "Tomatoes (2 large)". */
const COUNT_ENDS =
  /^\s*(?:(?:large|medium|small|whole|big|lg\.?|med\.?|sm\.?|extra[-\s]large)\s*)?(?:[,;)\]]|$)/iu;

/** Words before a trailing amount that make it something else: "or 1 tsp", "makes 2 cups". */
const NOT_TRAILING =
  /\b(?:or|and|plus|makes?|yields?|serves|for|to|with|of|than|per|each|about|from|in|into|by|at|on|using)\s*$/iu;

/**
 * A label that isn't an ingredient, before a number: "Oven: 350", "Serves: 4", "Calories: 250",
 * "Speed: 4". The number isn't an amount to scale.
 */
export const NOT_FOOD_LABEL =
  /^\s*(?:oven|temp|temperature|heat|calories|kcal|energy|protein|carbs|carbohydrates?|fib(?:er|re)|sodium|cholesterol|saturated\s+fat|ph|altitude|elevation|speed|setting|power|watts?|rack|shelf|position|hydration|days?|layers?|tiers?|levels?|stage|step|part|phase|round|batch|servings?|serves|portions|yields?|makes|time|prep(?:\s+time)?|cook(?:ing)?(?:\s+time)?|total(?:\s+time)?|bake(?:\s+time)?|chill(?:\s+time)?|size|number|no|page|note|version|gas(?:\s+mark)?|mark)\s*(?:[:=–—-]|\.{2,})/iu;

const COUNT_WORD =
  /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?![\p{L}])/iu;

/**
 * An amount written after the ingredient's name (U28): "Flour, 2 cups", "Milk - 1 cup", "Sugar
 * 1 cup", "Eggs: 2", "Carrots x 2", "Onion, 1 large", "Optional: 1/2 cup chocolate chips". Only
 * when nothing but words (and names like "2% milk") comes before it.
 */
function trailingAmount(text: string): { amount: Amount; at: number; label: boolean } | null {
  if (
    !/[\d¼-¾⅐-⅞]|\b(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/iu.test(
      text,
    )
  )
    return null;
  if (NOT_FOOD_LABEL.test(text)) return null;
  for (let j = 1; j < text.length; j++) {
    if (/[\p{L}\p{N}/⁄]/u.test(text[j - 1] ?? "")) continue;
    if (/[.,]/u.test(text[j - 1] ?? "") && /\d/u.test(text[j - 2] ?? "")) continue;
    const c = text.slice(j);
    const digit = /^[\d¼-¾⅐-⅞]/u.test(c);
    const countWord = COUNT_WORD.test(c);
    if (!digit && !countWord && !APPROX.test(c) && !/^an?\s/iu.test(c)) continue;
    const prefix = text.slice(0, j);
    if (/\d/u.test(prefix.replace(NAME_NUMBERS, ""))) return null;
    if (!/\p{L}/u.test(prefix)) continue;
    if (NOT_TRAILING.test(prefix) || /\b(?:makes?|yields?|serves)\b/iu.test(prefix)) continue;
    const a = readAmount(text, j);
    if (!a || a.unitKind === "length" || isName(text, a)) continue;
    // A name is a few words: "Plain flour 250g", "Chicken thighs (about 2 lb)"; longer is a note.
    const words = prefix.split(/\s+/u).filter((w) => /\p{L}/u.test(w)).length;
    const separated = /(?:[,:;([–—…]|\s[-x×]|\.{2,})\s*$/u.test(prefix) && words <= 8;
    const afterWord = /\p{L}\s+$/u.test(prefix) && words <= 4 && !/[:.!?]/u.test(prefix);
    const label = /:\s*$/u.test(prefix) && /^\s+\p{L}/u.test(text.slice(a.end)) && !!a.unit;
    if (a.unitKind === "imprecise" && a.low === 0) {
      if (separated) return { amount: a, at: j, label: false };
      continue;
    }
    if (!digit && !countWord && !a.unit) continue;
    if (a.unit && (separated || afterWord)) return { amount: a, at: j, label };
    // A plain count: "Eggs: 2", "Onion, 1 large", "Eggs: one". A big number or a decimal with no
    // unit ("Altitude: 5000", "pH: 4.6") isn't how many of something.
    const plainCount = a.high === null ? a.low < 100 : (a.high ?? 0) < 100;
    const decimal = /\d[.,]\d/u.test(text.slice(a.start, a.end));
    if (!a.unit && separated && plainCount && !decimal && COUNT_ENDS.test(text.slice(a.end))) {
      return { amount: a, at: j, label: false };
    }
  }
  return null;
}

/** The bracket `at` is inside, if any: where it opens and closes. */
function insideBracket(text: string, at: number): { open: number; close: number } | null {
  const open = Math.max(text.lastIndexOf("(", at), text.lastIndexOf("[", at));
  if (open === -1) return null;
  const closing = text[open] === "(" ? ")" : "]";
  const before = text.indexOf(closing, open);
  if (before !== -1 && before < at) return null;
  const close = text.indexOf(closing, at);
  return close === -1 ? null : { open, close };
}

const COUNT_NOT_BEFORE =
  /(?:\bnote|\bstep|#|\bno\.?|\bsize|\bserves|\bmakes?|\byields?|\bfor|\bper|\bnumber|\bpage|\bp\.|\bby|\binto|\bin|[-‐‑/x×.])\s*$/iu;
// After the number: what it measures isn't how many ("9 by 13", "16-20 count", "8 ct.", "2/3
// full", "6-pack").
const COUNT_NOT_AFTER =
  /^(?:\s*(?:%|percent\b|°|º|degrees?\b|[cf]\b|per\b|for\b|times\b|inch|in\b|"|”|cm\b|mm\b|minutes?\b|mins?\b|hours?\b|hrs?\b|seconds?\b|days?\b|weeks?\b|months?\b|years?\b|calories|kcal\b|cal\b|watts?\b|servings?\b|people\b|persons\b|portions\b|counts?\b|ct\b|full\b|packs?\b|pk\b|by\b|[x×](?:\b|\s*\d))|[-‐‑/:.]\s*\S)/iu;

/**
 * Counts in a note or an alternative (U28): "(2 lemons)", "(about 7)", "plus 1 yolk", "1 large or
 * 2 small shallots". They scale with the line. Counts that describe ("26 to 30 per pound", "see
 * note 3", "for 6") don't.
 */
function countsIn(text: string, from: number, taken: IngredientAmount[]): IngredientAmount[] {
  const found: IngredientAmount[] = [];
  const digits = /(?<![\p{L}\p{N}.,/⁄])[\d¼-¾⅐-⅞]/gu;
  digits.lastIndex = from;
  for (let m = digits.exec(text); m; m = digits.exec(text)) {
    const i = m.index;
    if (
      taken.some((t) => t.start <= i && i < t.end) ||
      found.some((t) => t.start <= i && i < t.end)
    ) {
      continue;
    }
    const before = text.slice(Math.max(0, i - 40), i);
    const inBracket = insideBracket(text, i) !== null;
    const afterJoin = /(?:\bplus|\+|\bor)\s+(?:about\s+|approximately\s+)?$/iu.test(before);
    if (!inBracket && !afterJoin) continue;
    if (COUNT_NOT_BEFORE.test(before)) continue;
    const q = readQuantity(text, i);
    if (!q || q.low <= 0 || q.low >= 1000) continue;
    // "(80/20)": a ratio. "(16/20)", "(21/25)": shrimp by the pound, a grade, not a fraction.
    const ratio = /^(\d+)\s*[/⁄]\s*(\d+)/u.exec(text.slice(i));
    if (ratio && Number(ratio[1]) >= Number(ratio[2])) continue;
    if (ratio && (ratio[1]?.length ?? 0) >= 2 && (ratio[2]?.length ?? 0) >= 2) continue;
    // "1 package (12) hot dog buns": a count in brackets right after a package is what one holds,
    // like "(14 oz)".
    const bracket = inBracket ? insideBracket(text, i) : null;
    if (bracket) {
      const before = text.slice(0, bracket.open).trimEnd();
      const container = taken.find(
        (t) => t.end === before.length && PACKAGES.has(t.unit ?? "") && t.role !== "size",
      );
      if (container || CONTAINER_BEFORE.test(before)) continue;
    }
    if (readAmount(text, i, true)) continue;
    if (COUNT_NOT_AFTER.test(text.slice(q.end))) continue;
    found.push({
      low: q.low,
      high: q.high,
      unit: null,
      role: "other",
      approximate: /\b(?:about|approximately|approx\.?|around|roughly)\s+$/iu.test(before),
      start: i,
      end: q.end,
    });
    digits.lastIndex = q.end;
  }
  return found;
}

/** Reads amounts one after another inside a bracket: "(8 Tbsp; 113g)", "(11 ounces/312 grams)". */
function bracketAmounts(
  text: string,
  from: number,
  close: number,
): { amounts: Amount[]; end: number } {
  const amounts: Amount[] = [];
  let at = skipSpaces(text, from);
  let end = from;
  for (;;) {
    const a = readAmount(text, at, true);
    if (!a || a.end > close) break;
    amounts.push(a);
    end = a.end;
    const join = /^\s*(?:[;/,]|\bor\b|=)\s*/iu.exec(text.slice(a.end));
    if (!join) break;
    at = a.end + join[0].length;
  }
  return { amounts, end };
}

/**
 * Measures whose size nobody knows, which a method uses as a pace or a portion ("letting each
 * spoonful soak in"): never scaled in a step, and "a spoonful of" is left as written, as "a pinch"
 * is (U28 part 2).
 */
export const PACE_MEASURES: ReadonlySet<string> = new Set(["spoonful", "mug", "glass"]);

/**
 * Whether "in" after a number is the word, not inches, from what follows it: "1 1/2 in the
 * sauce", "2 in total", "1 in batches" ("1 in. piece" is inches: the full stop says so). Shared
 * with shared/readingGaps.ts, so the "?" agrees with the reading.
 */
export const inIsWord = (after: string): boolean =>
  /^\s+(?:the|a|an|each|it|its|your|all|total|place|batches|two|three|half)\b/iu.test(after);

/** Words that say an amount is shared out: "divided", "split", "reserve 1 for the top". */
const SHARED_OUT = /\b(?:divided|divide|split|separated|reserv(?:e|ed|ing))\b/iu;
/** What comes after one part of a divided amount: "2 for the pan", "1/2 to finish", "3/4 and". */
const PART_AFTER =
  /^\s*(?:for\b|in\s+(?:the|a|an|each|it|its|your)\b|to\s+(?![\d¼-¾⅐-⅞])(?:the\s+)?\p{L}|on\s+top\b|as\b|at\b|with\b|and\b|&|\+|plus\b|[,;)\]]|$)/iu;
/** What says a part is for something: "2 for the pan", "1/2 in the sauce", "1/4 to finish". */
const PART_PURPOSE =
  /^\s*(?:for\b|in\s+(?:the|a|an|each|it|its|your)\b|to\s+(?![\d¼-¾⅐-⅞])(?:the\s+)?\p{L}|on\s+top\b|as\b|with\b)/iu;
/** What a part's number can't come after: "for 4", "makes 12", "see note 2", "#10". */
const PART_NOT_BEFORE =
  /(?:\bfor|\bper|\bserves|\bmakes?|\byields?|\bnote|\bstep|\bpage|\bp\.|#|\bno\.?|\bby|\binto|\bx|×)\s*$/iu;
/** What a bracket can't start with: "(plus 2 for dusting)" is extra, not a part of the whole. */
const EXTRA_FIRST = /^\s*(?:plus|extra|more|additional|add|\+)\s*$/iu;
/**
 * What a part's number can't be followed by: "1 for each batch", "2 per pot" say how much each
 * time, which may not double with the recipe.
 */
const PART_NOT_AFTER =
  /^\s*(?:for\s+(?:each|every)\b|per\b|each\b|apiece\b|a\s+(?:piece|time)\b)/iu;

/**
 * The parts of a divided amount, written as bare numbers (U28, owner's choice 2026-11-29: "it is
 * obvious to a baker that it is 2 tbsp for the pan and 1 tbsp for the crust"): "3 Tbsp butter,
 * divided (2 for the pan, 1 for the crust)", "2 cups sugar (1 1/2 for the cake, 1/2 for the
 * topping)", "1 cup milk, divided: 3/4 and 1/4", "24 chocolate wafers, divided 16 and 8". They take
 * the main amount's unit and scale with it. Only when a baker would read them so: the line says
 * the amount is shared out, or each part says what it's for, or the parts add up to the whole;
 * and never more than the whole. Numbers that mean something else ("(about 12 cookies)",
 * "(9-inch)", "(for 4)") leave the bracket alone.
 */
function dividedParts(
  text: string,
  main: IngredientAmount,
  taken: IngredientAmount[],
): IngredientAmount[] {
  const unit = main.unit ? unitNamed(main.unit) : undefined;
  if (main.high !== null || main.low <= 0 || main.between || main.parts) return [];
  if (unit && unit.kind !== "volume" && unit.kind !== "weight" && unit.kind !== "count") return [];
  // Where parts may be: each bracket after the main amount, and the words after "divided" outside
  // a bracket ("divided: 3/4 and 1/4", "divided 18 and 10").
  const regions: { from: number; to: number; into: boolean }[] = [];
  for (const m of text.slice(main.end).matchAll(/[([]/gu)) {
    const open = main.end + m.index;
    const p = paren(text, open);
    if (p) regions.push({ from: p.inner, to: p.close, into: false });
  }
  const said = SHARED_OUT.exec(text.slice(main.end));
  if (said) {
    const at = main.end + said.index + said[0].length;
    const lead = /^\s*(?:[:–—-]\s*|(into|between)\s+)?(?=[\d¼-¾⅐-⅞])/iu.exec(text.slice(at));
    if (lead && !insideBracket(text, at)) {
      const stop = /[;([]/u.exec(text.slice(at));
      regions.push({
        from: at + lead[0].length,
        to: stop ? at + stop.index : text.length,
        into: !!lead[1],
      });
    }
  }
  const sharedOut = SHARED_OUT.test(text);
  const found: IngredientAmount[] = [];
  // An amount in a part's own unit, in the main amount's: "6 Tbsp" of "1/2 cup" is 0.375.
  const inMain = (a: { low: number; unit: string | null }): number | null => {
    if (a.unit === main.unit) return a.low;
    const from = unitNamed(a.unit ?? "");
    if (!unit?.base || !from?.base || from.kind !== unit.kind) return null;
    return (a.low * from.base) / unit.base;
  };
  for (const region of regions) {
    const parts: IngredientAmount[] = [];
    let purposes = 0;
    let other = false;
    // The amounts written with their own unit in the region: a bare number after one shares its
    // unit ("(6 Tbsp for the meringue, 2 for the yolks)"), and they count towards the whole.
    let lastUnit: { unit: string; start: number; end: number } | null = null;
    let total = 0;
    let comparable = true;
    const digits = /(?<![\p{L}\p{N}.,/⁄])[\d¼-¾⅐-⅞]/gu;
    digits.lastIndex = region.from;
    for (let m = digits.exec(text); m && m.index < region.to; m = digits.exec(text)) {
      const i = m.index;
      // A number with its own unit is an amount of its own.
      const own = taken.find((t) => t.start <= i && i < t.end) ?? readAmount(text, i, true) ?? null;
      if (own) {
        digits.lastIndex = own.end;
        if (own.end > region.to || !own.unit) continue;
        const kind = unitNamed(own.unit)?.kind;
        if (kind !== "volume" && kind !== "weight" && kind !== "count") continue;
        lastUnit = { unit: own.unit, start: own.start, end: own.end };
        const value = inMain(own);
        if (value === null) comparable = false;
        else total += value;
        continue;
      }
      const q = readQuantity(text, i);
      if (!q || q.end > region.to) {
        other = true;
        break;
      }
      const after = text.slice(q.end, region.to);
      if (
        PART_NOT_BEFORE.test(text.slice(region.from, i)) ||
        EXTRA_FIRST.test(text.slice(region.from, i)) ||
        PART_NOT_AFTER.test(after) ||
        !PART_AFTER.test(after) ||
        q.low <= 0
      ) {
        other = true;
        break;
      }
      if (PART_PURPOSE.test(after)) purposes += 1;
      const from = lastUnit ?? { unit: main.unit, start: main.start, end: main.end };
      const part: IngredientAmount = {
        low: q.low,
        high: q.high,
        unit: from.unit,
        role: "other",
        approximate: false,
        start: q.start,
        end: q.end,
        unitFrom: { start: from.start, end: from.end },
      };
      parts.push(part);
      const value = inMain(part);
      const top = inMain({ low: q.high ?? q.low, unit: from.unit });
      if (value === null || top === null) comparable = false;
      else {
        total += value;
        if (top > main.low * 1.02) other = true;
      }
      digits.lastIndex = q.end;
    }
    if (other || parts.length === 0) continue;
    // One whole number on its own, the line not saying it's shared out: "3 cups strawberries (2
    // for garnish)" is 2 strawberries to a baker, not 2 cups. A fraction ("(1/4 for the cake)")
    // or a count unit ("4 cloves garlic (2 for the sauce)") can only be the same measure.
    const lone = parts.length === 1 && lastUnit === null ? parts[0] : undefined;
    if (
      lone &&
      !sharedOut &&
      Number.isInteger(lone.low) &&
      lone.high === null &&
      (unit?.kind === "volume" || unit?.kind === "weight")
    ) {
      continue;
    }
    // Never more than the whole; and when the units can't be compared, only parts that say what
    // they're for.
    if (comparable && total > main.low * 1.02) continue;
    const addsUp = comparable && Math.abs(total - main.low) <= main.low * 0.02;
    const ofTheWhole = parts.length >= 2 || lastUnit !== null;
    // "divided into 4" is how many parts, not how much: only parts that add up.
    if (region.into) {
      if (!(addsUp && ofTheWhole)) continue;
    } else if (!(
      (addsUp && ofTheWhole) ||
      (comparable && sharedOut) ||
      purposes === parts.length
    )) {
      continue;
    }
    found.push(...parts);
  }
  return found;
}

/**
 * Reads an ingredient line. Lines with no amount ("Kosher salt and pepper") have a null
 * quantity and the whole line as the item. Never throws, whatever the text.
 */
export function readIngredient(text: string): ParsedIngredient & { amounts: IngredientAmount[] } {
  const amounts: IngredientAmount[] = [];
  let notes: string[] = [];
  let i = skipSpaces(text, 0);
  // "Part 1: 3 eggs", "Step 2) 1 cup milk": which part, not how much.
  const part =
    /^((?:part|step|stage|phase|layer|tier|day|round|batch|option|method|version)\s+\d+[a-z]?)\s*[:.)–—-]\s*/iu.exec(
      text.slice(i),
    );
  if (part) {
    notes.push(part[1] ?? "");
    i += part[0].length;
  }
  // "Scant 1 cup sugar", "heaping 1/2 cup": how it's measured, said before the amount (U28).
  const lead =
    /^(scant|heaping|heaped|generous|rounded|level|good|full|big)\s+(?=[\d¼-¾⅐-⅞])/iu.exec(
      text.slice(i),
    );
  if (lead) {
    notes.push(lead[1] ?? "");
    i += lead[0].length;
  }
  let main = readAmount(text, i);
  // A number on its own, with nothing after it, isn't an ingredient's amount; nor is one that's
  // part of a name ("7-Up", "2% milk").
  if (main && !main.unit && /^\s*$/.test(text.slice(main.end))) main = null;
  if (main && isName(text, main)) main = null;
  // "one-pot pasta sauce", "two-bite brownies", "a la carte": a name, not how many.
  if (main && !main.unit && main.high === null) {
    const words = /^\p{L}/u.test(text.slice(main.start, main.end));
    if (words && /^[‐‑-]\p{L}/u.test(text.slice(main.end))) main = null;
    else if (
      /^an?$/iu.test(text.slice(main.start, main.end)) &&
      /^\s+la\b/iu.test(text.slice(main.end))
    )
      main = null;
  }
  // "9x13 pan, greased", "8 by 8 dish": a pan's size, not how many.
  if (main && !main.unit && main.high === null) {
    const by = /^\s*(?:[x×]|by)\s*(?=[\d¼-¾⅐-⅞])/iu.exec(text.slice(main.end));
    const other = by ? readAmount(text, main.end + by[0].length) : null;
    const pan = other?.unitKind === "length" && PAN_AFTER.test(text.slice(other.end));
    if (by && (!other?.unit || pan)) main = null;
  }
  // "2 cl garlic": cloves, written short on a card.
  if (
    main?.unit === "centiliter" &&
    main.unitAt &&
    /^cl\.?$/iu.test(text.slice(main.unitAt.start, main.unitAt.end)) &&
    /^\s+(?:of\s+)?(?:fresh\s+|large\s+)?garlic/iu.test(text.slice(main.end))
  ) {
    // The number alone, so scaling leaves "cl" as written.
    const end = main.start + text.slice(main.start, main.unitAt.start).trimEnd().length;
    main = { ...main, unit: "clove", unitKind: "count", end };
  }
  // "A pinch of salt": an imprecise amount has no number to scale.
  let unitOnly: string | null = null;
  if (main?.unitKind === "imprecise" && main.low === 0) {
    unitOnly = main.unit;
    i = main.end;
    main = null;
  }
  // A line starting with an imprecise unit: "Pinch of salt", "Dash hot sauce", "small handful
  // parsley", "a few drops vanilla".
  if (!main && !unitOnly) {
    const vague = VAGUE.exec(text.slice(i))?.[0] ?? "";
    const u = readUnit(text, i + vague.length);
    if (
      u &&
      (u.unit.kind === "imprecise"
        ? vague.length > 0 || BARE_IMPRECISE.has(u.unit.name)
        : /\bfew\b/iu.test(vague) && (u.unit.name === "drop" || u.unit.name === "dash"))
    ) {
      unitOnly = u.unit.name;
      i = u.end;
    }
  }

  if (main?.unitKind === "length") {
    // "1-inch piece ginger", "2 inch cinnamon stick": the size of one piece.
    amounts.push(toAmount(main, "size"));
    i = main.end;
    const piece = readUnit(text, skipSpaces(text, i));
    if (piece?.unit.kind === "count") {
      unitOnly = piece.unit.name;
      i = piece.end;
    }
    main = null;
  }

  // "1 1/4-ounce envelope yeast": one envelope of a quarter ounce, not 1¼ ounces.
  if (main?.unit) {
    const split = /^(\d+)\s+(?=\d+\s*[/⁄]\s*\d+-)/.exec(text.slice(main.start));
    const size = split ? readAmount(text, main.start + split[0].length, true) : null;
    const container = size ? readUnit(text, skipSpaces(text, size.end)) : null;
    if (split && size && container?.unit.kind === "count") {
      const count = Number(split[1]);
      const end = main.start + (split[1]?.length ?? 0);
      amounts.push(
        toAmount({ ...main, low: count, high: null, unit: container.unit.name, end }, "main"),
        toAmount(size, "size"),
      );
      i = container.end;
      main = null;
    }
  }

  // No amount at the start: "Juice of 1 lemon" (the fruit's count), or the amount after the
  // name, "Flour, 2 cups" (U28).
  let itemBefore: string | null = null;
  let fromStart = false;
  if (!main && !unitOnly && amounts.length === 0) {
    const juice = JUICE_OF.exec(text.slice(i));
    const q = juice ? readQuantity(text, i + juice[0].length) : null;
    if (juice && q && !readAmount(text, q.start, true)) {
      main = {
        low: q.low,
        high: q.high,
        unit: null,
        unitKind: null,
        approximate: false,
        start: q.start,
        end: q.end,
      };
      fromStart = true;
    } else if (!juice) {
      const t = trailingAmount(text);
      if (t && t.amount.unitKind === "imprecise" && t.amount.low === 0) {
        unitOnly = t.amount.unit;
        itemBefore = text.slice(0, t.at);
        i = t.amount.end;
      } else if (t) {
        main = t.amount;
        if (t.label) notes.push(clean(text.slice(0, t.at)));
        else itemBefore = text.slice(0, t.at);
      }
    }
  }

  // "1 1/4 and 1/4 cups", "3/4 cup and 1/4 cup": two amounts, the line's quantity both together.
  let together: number | null = null;
  if (main) {
    const first = toAmount(main, "main");
    amounts.push(first);
    i = main.end;

    // "1 1/2 and 1/2 cups flour, divided", "1/2 and 1/4 cup": two amounts sharing the unit written
    // after the second (U28). Only after a fraction: "1 and 1/2 cups" is one and a half. And
    // "3/4 cup and 1/4 cup sugar": two parts, the item after them.
    const join = main.high === null ? /^\s*(?:and|&|\+|plus)\s+/iu.exec(text.slice(i)) : null;
    const next = join ? readAmount(text, i + join[0].length, true, false) : null;
    if (
      join &&
      next &&
      (next.unitKind === "volume" || next.unitKind === "weight") &&
      next.high === null &&
      !next.between &&
      !next.parts
    ) {
      if (!main.unit && !Number.isInteger(main.low)) {
        first.unit = next.unit;
        first.unitFrom = { start: next.start, end: next.end };
        amounts.push(toAmount(next, "other"));
        together = main.low + next.low;
        main = { ...main, unit: next.unit, unitKind: next.unitKind };
        i = next.end;
      } else if (main.unit && next.unit === main.unit && !/^\s*\+/u.test(join[0])) {
        amounts.push(toAmount(next, "other"));
        together = main.low + next.low;
        i = next.end;
      }
    }

    // "2 x 400 g tins", "2 × 14 oz cans": the number of them, then each one's size.
    const times = /^\s*[x×]\s*/iu.exec(text.slice(i));
    if (times && !main.unit) {
      const size = readAmount(text, i + times[0].length, true);
      if (size) {
        amounts.push(toAmount(size, "size"));
        i = size.end;
        const container = readUnit(text, skipSpaces(text, i));
        if (container?.unit.kind === "count") {
          (amounts[0] as IngredientAmount).unit = container.unit.name;
          i = container.end;
        }
      }
    }

    // "1 (14-ounce) can", "Two 28-ounce cans": a size, then what it's in. "1 #10 can": the can's
    // size by its number, a name.
    if (!main.unit) {
      const at = skipSpaces(text, i);
      const named = /^(?:#\s*\d+|no\.?\s*\d+)\s+/iu.exec(text.slice(at));
      const can = named ? readUnit(text, at + named[0].length) : null;
      const p = paren(text, at);
      const inside = p ? bracketAmounts(text, p.inner, p.close) : null;
      const size = p ? (inside?.amounts[0] ?? null) : readAmount(text, at, true);
      if (named && can?.unit.kind === "count") {
        (amounts[0] as IngredientAmount).unit = can.unit.name;
        i = can.end;
      } else if (
        size &&
        (!p || /^\s*(?:each\s*)?$/iu.test(text.slice(inside?.end ?? 0, p.close)))
      ) {
        const after = p ? p.close + 1 : size.end;
        const container = readUnit(text, skipSpaces(text, after));
        if (container?.unit.kind === "count") {
          for (const s of p ? (inside?.amounts ?? []) : [size]) amounts.push(toAmount(s, "size"));
          (amounts[0] as IngredientAmount).unit = container.unit.name;
          i = container.end;
        } else if (!p) {
          // "Four 5-ounce chicken breasts", "2 1½"-thick steaks": the size of each.
          amounts.push(toAmount(size, "size"));
          i = size.end;
        }
      }
    }

    // "10 ounces, weight": some sites say which kind of ounce.
    const weight = /^\s*,?\s*(?:weight|wt\.?)(?![\p{L}])/iu.exec(text.slice(i));
    if (weight && main.unitKind === "weight") i += weight[0].length;

    // The same amount another way, right after: "(190 g)", "/ 240 ml", "(about 3/4 cup)",
    // "8 tablespoons 1 stick butter", "(8 Tbsp; 113g)". After a package size, it's that size
    // another way.
    const sized = amounts[amounts.length - 1]?.role === "size";
    const role: AmountRole = (amounts[0] as IngredientAmount).unit || sized ? "alternate" : "size";
    const at = skipSpaces(text, i);
    const p = paren(text, at);
    const slash = /^\/\s*/.exec(text.slice(at));
    if (p) {
      const inside = bracketAmounts(text, p.inner, p.close);
      if (inside.amounts.length) {
        for (const alt of inside.amounts) amounts.push(toAmount(alt, role));
        const rest = clean(text.slice(inside.end, p.close));
        if (rest) notes.push(rest);
        i = p.close + 1;
      }
    } else if (slash) {
      const alt = readAmount(text, at + slash[0].length, true);
      if (alt && role === "alternate") {
        amounts.push(toAmount(alt, "alternate"));
        i = alt.end;
      }
    } else if (main.unit) {
      // "2 cups, 250g flour": after a comma only a metric amount for a US one, or the other way.
      const comma = /^,\s*/u.exec(text.slice(at));
      const alt = readAmount(text, comma ? at + comma[0].length : at, true);
      const otherSystem = !!alt?.unit && METRIC_UNITS.has(alt.unit) !== METRIC_UNITS.has(main.unit);
      if (
        alt &&
        (alt.unitKind === "volume" || alt.unitKind === "weight" || alt.unitKind === "count") &&
        (!comma || (otherSystem && alt.unitKind !== "count"))
      ) {
        amounts.push(toAmount(alt, "alternate"));
        i = alt.end;
      }
    }
  }

  const of = /^\s*of\s+/iu.exec(text.slice(i));
  if (of && (main?.unit || unitOnly || amounts[0]?.unit)) i += of[0].length;

  // The rest: the item, then a note after the first comma. Parenthesised words are notes.
  const restStart = i;
  const itemStart = fromStart ? 0 : i;
  const parens: string[] = [];
  const rest = text
    .slice(itemStart)
    .replace(/\(([^)]*)\)|\[([^\]]*)\]/g, (whole, a?: string, b?: string) => {
      parens.push(a ?? b ?? "");
      return " ".repeat(whole.length);
    });
  const comma = rest.search(/,|;|\s[-–—]\s/);
  let item = clean(comma === -1 ? rest : rest.slice(0, comma));
  let tail = comma === -1 ? "" : clean(rest.slice(comma + 1));
  // "1 cup, loosely packed rice": the ingredient comes after the comma.
  if (!item && tail) {
    const next = tail.search(/,|;/);
    item = clean(next === -1 ? tail : tail.slice(0, next));
    tail = next === -1 ? "" : clean(tail.slice(next + 1));
  }
  // "Flour, 2 cups, sifted": the name came first.
  if (itemBefore !== null) {
    const words = itemBefore
      .replace(/[([][^)\]]*$/u, "")
      .replace(/(?:\s+[x×]|\s*\.{2,}|[\s,:;–—-])+$/u, "");
    const split = words.search(/,|;|\s[-–—]\s/);
    const before = clean(split === -1 ? words : words.slice(0, split));
    const beforeNote = split === -1 ? "" : clean(words.slice(split + 1));
    // "Oil, for frying (4 to 6 cups)": the bracket the amount was in closes here.
    const after = clean(item.replace(/^[\s)\]]+/u, ""));
    tail = [beforeNote, after, tail].filter(Boolean).join(", ");
    item = before;
  }
  notes = [...notes, ...(tail ? [tail] : []), ...parens.map(clean).filter(Boolean)];

  // Every other amount on the line ("or 1 teaspoon extract", "½ 4.25-ounce can"), and counts in
  // its notes ("(2 lemons)", "plus 1 yolk").
  const others = amountsIn(text, restStart, text.length);
  // "or 1 can (14 oz)": what that package holds, in brackets right after it.
  for (const o of others) {
    if (o.role !== "other" || !PACKAGES.has(o.unit ?? "")) continue;
    const p = paren(text, skipSpaces(text, o.end));
    if (!p) continue;
    const inside = others.filter((x) => x !== o && x.start >= p.inner && x.end <= p.close);
    const only = bracketAmounts(text, p.inner, p.close);
    if (inside.length && /^\s*(?:each\s*)?$/iu.test(text.slice(only.end, p.close))) {
      for (const x of inside) x.role = "size";
    }
  }
  const mainAmount = amounts.find((a) => a.role === "main");
  amounts.push(...others);
  amounts.push(...countsIn(text, mainAmount ? mainAmount.end : restStart, amounts));
  if (mainAmount) {
    // A bare number read as a count ("1/2 to finish") may be a part of a divided amount instead.
    const counts = amounts.filter((a) => a.role === "other" && a.unit === null);
    const parts = dividedParts(
      text,
      mainAmount,
      amounts.filter((a) => !counts.includes(a)),
    );
    for (const c of counts) {
      if (parts.some((p) => p.start < c.end && c.start < p.end))
        amounts.splice(amounts.indexOf(c), 1);
    }
    amounts.push(...parts);
  }

  const first = amounts.find((a) => a.role === "main");
  return {
    quantity: first
      ? together !== null && first.high === null
        ? { low: together, high: null }
        : { low: first.low, high: first.high }
      : null,
    unit: first?.unit ?? unitOnly,
    item: item || null,
    note: notes.length ? notes.join("; ") : null,
    amounts,
  };
}

// ---------------------------------------------------------------------------------------------
// Standard abbreviations
// ---------------------------------------------------------------------------------------------

/**
 * How Fennl writes a unit that was abbreviated (owner's choice 2026-10-21: "teas" and "teasp"
 * are an older way of writing tsp). Units written out in full ("teaspoon", "cups") stay as
 * written; so do the ones not listed here.
 */
const STANDARD: Record<string, { one: string; many: string; full: string[] }> = {
  teaspoon: {
    one: "tsp",
    many: "tsp",
    full: ["teaspoon", "teaspoons", "teaspoonful", "teaspoonfuls", "teaspoonsful"],
  },
  tablespoon: {
    one: "Tbsp",
    many: "Tbsp",
    full: ["tablespoon", "tablespoons", "tablespoonful", "tablespoonfuls", "tablespoonsful"],
  },
  cup: { one: "cup", many: "cups", full: ["cup", "cups", "cupful", "cupfuls", "cupsful"] },
  ounce: { one: "oz", many: "oz", full: ["ounce", "ounces"] },
  pound: { one: "lb", many: "lb", full: ["pound", "pounds"] },
};

/**
 * Writes the abbreviated units after amounts the standard way: "1/2 teas salt" becomes
 * "1/2 tsp salt", "1T butter" "1 Tbsp butter", "2 C milk" "2 cups milk", "1/2 t soda" "1/2 tsp
 * soda". Only a unit right after a number changes, so words that only look like one ("Add a
 * c") stay. The abbreviation's full stop goes ("1 tsp. salt"), except in a step where it also
 * ends the sentence ("Add 2 C. Stir").
 */
export function standardUnits(
  text: string,
  kind: "ingredient" | "step",
  only?: keyof typeof STANDARD,
): string {
  let out = "";
  let from = 0;
  let i = 0;
  while (i < text.length) {
    const startsNumber =
      /[\d¼-¾⅐-⅞]/u.test(text[i] ?? "") && !(i > 0 && /[\p{L}\p{N}/⁄.]/u.test(text[i - 1] ?? ""));
    const q = startsNumber ? readQuantity(text, i) : null;
    if (!q || q.word) {
      i++;
      continue;
    }
    const gap = /^(?:\s*[-‐‑]\s*|\s*)/u.exec(text.slice(q.end))?.[0] ?? "";
    const at = q.end + gap.length;
    const u = gap.length || /^[\p{L}#]/u.test(text.slice(q.end)) ? readUnit(text, at) : null;
    const standard = u ? STANDARD[u.unit.name] : undefined;
    if (!u || !standard || (only && u.unit.name !== only)) {
      i = q.end;
      continue;
    }
    const dot = text[u.end - 1] === ".";
    const written = text.slice(at, dot ? u.end - 1 : u.end);
    // "180 C" is an oven in Celsius, never 180 cups (as readIngredient reads it).
    const celsius = /^c$/iu.test(written) && Math.max(q.low, q.high ?? 0) >= 20;
    if (celsius || standard.full.includes(written.toLowerCase())) {
      i = u.end;
      continue;
    }
    const many = (q.high ?? q.low) > 1;
    const endsSentence = kind === "step" && /^(?:\s+\p{Lu}|\s*$)/u.test(text.slice(u.end));
    out +=
      text.slice(from, q.end) +
      (gap || " ") +
      (many ? standard.many : standard.one) +
      (dot && endsSentence ? "." : "");
    from = u.end;
    i = u.end;
  }
  return out + text.slice(from);
}

/**
 * "c" and "c." after an amount written as "cup" or "cups" in every import (owner's choice
 * 2026-12-12: "c." is well known to be cups), web pages and other apps' libraries included,
 * which otherwise keep their own wording ("3/4 c. oats" becomes "3/4 cup oats").
 */
export function standardCups(text: string, kind: "ingredient" | "step"): string {
  return /(?<![\p{L}])c\b/iu.test(text) ? standardUnits(text, kind, "cup") : text;
}

/** Units baking soda is measured in, so "1 can soda" stays a drink. */
const SODA_UNITS = new Set(["teaspoon", "tablespoon", "pinch", "dash"]);

/**
 * An ingredient line written the standard way: units as standardUnits writes them, and "soda"
 * measured by the spoon as "baking soda" (owner's choice 2026-10-21: on a recipe card "soda"
 * almost always means baking soda). "Club soda", "soda water" and "1 can soda" stay.
 */
export function standardIngredient(text: string): string {
  const line = standardUnits(text, "ingredient");
  const read = readIngredient(line);
  if (!read.item || !/^soda$/i.test(read.item) || !SODA_UNITS.has(read.unit ?? "")) return line;
  const main = read.amounts.find((a) => a.role === "main");
  const from = main?.end ?? 0;
  return (
    line.slice(0, from) +
    line
      .slice(from)
      .replace(/(?<![\p{L}\p{N}])(s)oda(?![\p{L}\p{N}])/iu, (_, s: string) =>
        s === "S" ? "Baking soda" : "baking soda",
      )
  );
}
