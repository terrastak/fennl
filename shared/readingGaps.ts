import { stepTimes } from "./cook";
import {
  amountsWithin,
  inIsWord,
  NOT_FOOD_LABEL,
  panSizes,
  readIngredient,
  UNITS,
  unitNamed,
} from "./ingredients";
import { readPan } from "./pans";

/**
 * The parts of a line Fennl couldn't read (U28, owner's choice 2026-11-28): where the editor shows
 * a "?" and a dashed underline, and what Fennl keeps a record of so the readers can be improved.
 * Pure: it only looks at what Fennl's own readers found in the line (shared/ingredients.ts,
 * shared/cook.ts) and at a short list of things that look like numbers but aren't amounts
 * (temperatures, percentages, step numbers, brand names, pan sizes).
 *
 * A part is marked when it carries an amount, a unit or a time Fennl didn't place ("1 dsp", "3
 * more minutes" if it weren't read, "one cup" in words, "1:30"), when an ingredient line has a
 * number but no amount Fennl found, or when what Fennl read is contradicted by the words around it
 * (a safety net for misreads: "half an hour" read as an hour). Plain words ("salt and pepper", "a
 * few sprigs") are never marked: there's nothing to read.
 */

export type GapKind = "ingredient" | "step";

export type GapReason =
  /** A number and a unit Fennl knows, not read: "(8 Tbsp; 113g)". */
  | "amount-unread"
  /** A number and a measure Fennl has no unit for: "2 ladles". */
  | "unit-unknown"
  /** A number, a describing word, then a unit, not read: "1 very full cup". */
  | "word-between"
  /** A number and a unit of time, not read. */
  | "time-unread"
  /** A number written in a form Fennl can't read: "1:30", "1,000,000 g", "1¹⁄₂". */
  | "number-form"
  /** An amount in words, not read: "one cup". */
  | "amount-in-words-unread"
  /** A time in words, not read: "a fortnight"... "eight minutes" if it weren't. */
  | "time-in-words-unread"
  /** An ingredient line with a number in it but no amount Fennl found: "Eggs 2 large". */
  | "no-amount"
  /** An amount Fennl read that the words around it contradict. */
  | "amount-misread"
  /** A time Fennl read that the words around it contradict. */
  | "time-misread";

/** A part of a line Fennl couldn't read: `text.slice(start, end)`, and why. */
export interface ReadingGap {
  start: number;
  end: number;
  text: string;
  reason: GapReason;
}

type Span = readonly [number, number];
const overlaps = (a: Span, b: Span) => a[0] < b[1] && b[0] < a[1];

// ---------------------------------------------------------------------------------------------
// Units and words
// ---------------------------------------------------------------------------------------------

const SPELLINGS = UNITS.flatMap((u) => [...u.words, ...(u.exact ?? [])].map((w) => ({ w, u })));

function unitOf(word: string) {
  const w = word.replace(/\.$/u, "");
  return (
    SPELLINGS.find((s) => (s.u.exact ?? []).includes(w))?.u ??
    SPELLINGS.find((s) => s.u.words.includes(w.toLowerCase()))?.u
  );
}
const isUnitWord = (w: string) => unitOf(w) !== undefined;
/**
 * Whether a unit word after a number is a unit there: a glass or a mug only of something ("2
 * glasses" are glasses), "in" not as the word ("1 1/2 in the sauce", `inIsWord`). As
 * shared/ingredients.ts reads them.
 */
function unitHere(word: string, after: string): boolean {
  const w = word.replace(/\.$/u, "");
  if (/^(?:glass(?:es)?|mugs?)$/iu.test(w) && !/^\s+of\b/iu.test(after)) return false;
  if (/^in$/iu.test(word) && inIsWord(after)) return false;
  return isUnitWord(w);
}
const isMeasured = (w: string) => ["volume", "weight"].includes(unitOf(w)?.kind ?? "");
const isMeasuredUnit = (name: string) => ["volume", "weight"].includes(unitNamed(name)?.kind ?? "");

/**
 * A number with a letter typed for a digit, then a time or a unit: "1o minutes", "2O minutes",
 * "l5 minutes", "25 to 3O minutes", "1O-12 minutes" (an l only first: "1l" is a litre).
 */
const LETTER_NUMBER =
  /(?<![\p{L}\p{N}])(?:[lI]?\d+[oO]+\d*|[lI]\d+)(?![\p{L}\p{N}])(?:\s*(?:-|–|to|or)\s*\d+(?:[.,]\d+)?)?/gu;

/** Things a recipe lists that are tools, not food: "2 heat-safe cooling racks". */
const EQUIPMENT =
  /^(?:racks?|sheets?|pans?|trays?|tins?|bowls?|ramekins?|skewers?|dish(?:es)?|mou?lds?|jars?|thermometers?|spatulas?|whisks?|towels?|cloths?|containers?|cutters?|boards?|pots?|saucepans?|skillets?|forks?|knives|knife|liners?|lids?|plates?|platters?|toothpicks?|piping|tips?|nozzles?)$/iu;

/**
 * Measures people write that Fennl has no unit for. Spoonfuls, ladles, mugs and glasses of
 * something are read since U28's second part (a baker knows what they mean); what's left is a
 * word cut short.
 */
const UNKNOWN_MEASURES = ["tablesp"];
const UNKNOWN_RE = new RegExp(`^(?:${UNKNOWN_MEASURES.join("|")})(?![\\p{L}])\\.?`, "iu");
/** The unknown measures that are volumes, the only kind that matters in a step. */
const STEP_MEASURE = /^tablesp(?![\p{L}])\.?/iu;
/** Words that sit between a number and its unit: "1 heaping tablespoon", "2 small cans". */
const BETWEEN =
  /^(?:heaping|heaped|rounded|level|scant|generous|good|full|big|large|small|medium|lg|med|sm|lge|fat|packed|lightly|firmly|loosely|slightly|well|very|extra|standard|regular|healthy)$/iu;
const TIME_WORD = /^(?:hrs?|hours?|mins?|minutes?|secs?|seconds?)$/iu;
const SHORT = new Set(["c", "t", "l", "g", "in", "T", "ts", "Tb", "TB", "tb", "#"]);

/** Units long enough that a word one letter off can only be them ("tablesoons"). */
const LONG_UNITS = [
  "tablespoonfuls",
  "tablespoonful",
  "teaspoonfuls",
  "teaspoonful",
  "tablespoons",
  "tablespoon",
  "teaspoons",
  "teaspoon",
];

/** Whether `a` becomes `b` with one letter added, taken away, changed, or two swapped. */
function oneOff(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/**
 * The unit a misspelt word after a number is, when it can only be one (U28): "tablesoons" is
 * "tablespoons", "teasoons" "teaspoons". A typo, so it keeps its "?"; this is the fix to offer.
 * Null for a word that's already a unit, or isn't one letter off a long one.
 */
export function misspeltUnit(word: string): string | null {
  const w = word.replace(/\.$/u, "");
  if (w.length < 6 || isUnitWord(w) || !/^\p{L}+$/u.test(w)) return null;
  const lower = w.toLowerCase();
  const plural = lower.endsWith("s");
  const hits = LONG_UNITS.filter((u) => oneOff(lower, u));
  const hit = hits.find((u) => u.endsWith("s") === plural) ?? hits[0];
  if (!hit) return null;
  return w[0] === w[0]?.toUpperCase() ? (hit[0]?.toUpperCase() ?? "") + hit.slice(1) : hit;
}

const NUMBER_TOKEN =
  /(?:\d+(?:[.,]\d+)?(?:\s*[/⁄]\s*\d+)?|[¼-¾⅐-⅞]|[⁰¹²³⁴-⁹]+⁄[₀-₉]+)(?:\s*[¼-¾⅐-⅞])?/gu;

/** The word after `at` (past a hyphen or spaces), with where it is. */
function nextWord(text: string, at: number): { word: string; start: number; end: number } | null {
  const m = /^(\s*-?\s*)([\p{L}#"”']+\.?)/u.exec(text.slice(at));
  if (!m) return null;
  const start = at + (m[1]?.length ?? 0);
  return { word: m[2] ?? "", start, end: start + (m[2]?.length ?? 0) };
}

/** A range's first number just before `at` ("170 to 225g"): where it starts. */
function rangeStart(text: string, at: number): number {
  const m = /(?:\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?|[¼-¾⅐-⅞])\s*(?:to|-|–|or)\s*$/u.exec(
    text.slice(0, at),
  );
  return m ? at - m[0].length : at;
}

/** Where things that look like numbers but aren't amounts are written. */
function notAmounts(text: string, kind: GapKind): Span[] {
  const spans: Span[] = [];
  const add = (re: RegExp) => {
    for (const m of text.matchAll(re)) spans.push([m.index, m.index + m[0].length]);
  };
  // Temperatures: 350°F, 350 F, 180C, 350 degrees, 180 deg C, gas mark 4, mark 5.
  add(/\d+(?:\s*[-–]\s*\d+)?\s*(?:[°º˚℉℃]\s*[FC]?|degrees?\b(?:\s*[FC]\b)?|deg\.?\s*[FC]\b)/giu);
  add(/\b\d{2,3}(?:\s*[-–]\s*\d{2,3})?\s*[FCfc]\b\.?(?:\s+fan)?/gu);
  add(/\bfan\s+\d{2,3}\s*[FC]?\b/giu);
  add(/\b(?:gas(?:\s+mark)?|mark)\s*\d+/giu);
  if (kind === "step") {
    add(/\b(?:at|to|reaches|reads|down\s+to)\s+\d{2,3}\b(?!\s*(?:%|-|\/|[\p{L}]))/giu);
  }
  // Percentages, ratios, ordinals, step numbers, model and size numbers, servings.
  add(/\d+(?:\.\d+)?\s*(?:%|percent\b)/giu);
  add(/\b\d+\s*\/\s*\d+(?=\s*(?:\)|ground|lean|beef|mince))/giu);
  add(/\b\d+(?:st|nd|rd|th)\b/giu);
  if (kind === "step") add(/^\s*(?:step\s*)?\d+[a-z]?\s*[.):]/giu);
  add(
    /\b(?:part|step|stage|phase|layer|tier|day|round|batch|option|method|version)\s+\d+[a-z]?\b/giu,
  );
  add(/(?:#|\bno\.?\s*|\bnumber\s+|\bsize\s+|\bspeed\s+|\bnote\s+|\btip\s+|\bwilton\s+)\d+\w*/giu);
  add(/\b(?:makes?|serves|yields?)\s+\d+\b/giu);
  if (kind === "ingredient") {
    add(/\bfor\s+\d+\b(?=\s*(?:[,)]|$|for\b|people|servings?|persons?))/giu);
  }
  // Brands and names with numbers.
  add(
    /\b(?:7[\s-]?up|v[\s-]?8|a\.?1\.?|heinz\s+57|\d+x\s+(?:sugar|confectioners|powdered)|\d+[\s-]?(?:grain|spice|bean)\b|00\s+flour|tipo\s+00|1-2-3|\d+\s+musketeers)/giu,
  );
  // Sizes and pans: 9x13, 9-by-13, 1-inch, 2 mm, a 12-cup muffin tin.
  // (Spaces bounded, so a line pasted with long runs of spaces stays quick.)
  add(
    /\d+(?:[ \t]{0,3}[½¼¾])?[ \t]{0,3}(?:-?[ \t]{0,3}(?:inch|in\.?|"|”|cm|mm))?[ \t]{0,3}(?:x|×|by)[ \t]{0,3}-?[ \t]{0,3}\d+(?:[ \t]{0,3}-?[ \t]{0,3}(?:inch(?:es)?|in\.?|"|”|cm))?/giu,
  );
  add(/\d+(?:[.,]\d+)?\s*-?\s*(?:mm|millimet(?:er|re)s?)\b/giu);
  add(
    /\b\d+\s*-?\s*(?:count|hole|piece)\s+(?:mini\s+|standard\s+|jumbo\s+)?(?:muffin|cupcake|bundt|tube|tart|madeleine)/giu,
  );
  // Hyphenated time words that describe something: "in 1-second pulses", "5-second intervals".
  add(/\b\d+-(?:second|minute)\s+(?:pulses|intervals|increments|bursts|blasts)/giu);
  for (const p of panSizes(text)) spans.push([p.start, p.end]);
  const pan = readPan(text);
  if (pan) {
    const at = text.indexOf(pan.words);
    if (at >= 0) spans.push([at, at + pan.words.length]);
  }
  return spans;
}

// ---------------------------------------------------------------------------------------------
// The rule
// ---------------------------------------------------------------------------------------------

const NUMBER_WORDS =
  "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|ninety";
const WORDS_RE = new RegExp(
  `\\b(?:(?:${NUMBER_WORDS})(?:[\\s-]+(?:and\\s+)?(?:a\\s+|one[\\s-])?(?:half|quarters?|thirds?|${NUMBER_WORDS}))?|half|a\\s+(?:third|quarter|half)|two[\\s-]thirds|three[\\s-]quarters|an?)\\b(?:\\s+of)?(?:\\s+an?)?\\s+([\\p{L}]+)`,
  "giu",
);

/**
 * The parts of an ingredient line or a step Fennl couldn't read, in order, each with why. An
 * empty list means Fennl read everything that looks like an amount or a time.
 */
export function readingGaps(text: string, kind: GapKind): ReadingGap[] {
  // Runs of spaces (text pasted from a PDF's columns) are read as one space, so a long run can't
  // slow the patterns down; the parts found are then placed back in the line as written.
  if (!/\s{2}/u.test(text)) return gapsIn(text, kind);
  let squeezed = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? "";
    if (/\s/u.test(c) && i > 0 && /\s/u.test(text[i - 1] ?? "")) continue;
    squeezed += c;
    at.push(i);
  }
  return gapsIn(squeezed, kind).map((g) => {
    const start = at[g.start] ?? 0;
    const end = (at[g.end - 1] ?? start) + 1;
    return { ...g, start, end, text: text.slice(start, end) };
  });
}

function gapsIn(text: string, kind: GapKind): ReadingGap[] {
  const out: ReadingGap[] = [];
  const amounts = kind === "ingredient" ? readIngredient(text).amounts : amountsWithin(text);
  const read = amounts.map((a) => ({
    span: [a.start, a.end] as Span,
    unit: a.unit,
    role: a.role,
  }));
  const times: Span[] = stepTimes(text).map((t) => [t.start, t.end]);
  const other = notAmounts(text, kind);
  const placedBy = (s: Span) => read.find((r) => overlaps(r.span, s));
  const isTime = (s: Span) => times.some((t) => overlaps(t, s));
  const isOther = (s: Span) => other.some((o) => overlaps(o, s));
  const placed = (s: Span) => placedBy(s) !== undefined || isTime(s) || isOther(s);
  const push = (start: number, end: number, reason: GapReason) => {
    if (out.some((o) => overlaps([o.start, o.end], [start, end]))) return;
    out.push({ start, end, text: text.slice(start, end), reason });
  };

  // 1. Numbers Fennl didn't place, followed by something unit-like, or written in a form Fennl
  //    can't read.
  for (const m of text.matchAll(NUMBER_TOKEN)) {
    const s: Span = [m.index, m.index + m[0].length];
    const inWord = s[0] > 0 && /[\p{L}\p{N}]/u.test(text[s[0] - 1] ?? "");
    const glued = /^(\d+\s*h\s*\d+|\d+:\d{2}\b)/iu.exec(text.slice(s[0]));
    if (glued && !inWord && !isTime(s)) {
      push(s[0], s[0] + glued[0].length, "number-form");
      continue;
    }
    const big = /^\d{1,3}(?:,\d{3}){2,}\b/u.exec(text.slice(s[0]));
    if (big && !inWord && isUnitWord(nextWord(text, s[0] + big[0].length)?.word ?? "")) {
      const u = nextWord(text, s[0] + big[0].length);
      push(s[0], u?.end ?? s[1], "number-form");
      continue;
    }
    if (/[⁰¹²³⁴-⁹]/u.test(m[0])) {
      const by = placedBy(s);
      if (!by || by.unit === null) {
        const u = nextWord(text, s[1]);
        push(s[0], u && isUnitWord(u.word) ? u.end : s[1], "number-form");
      }
      continue;
    }
    if (s[0] > 0 && /[\p{L}]/u.test(text[s[0] - 1] ?? "")) continue; // "V8", "A1"
    const by = placedBy(s);
    // "11/2 cups milk": 1½ typed without its space, read as 5½ cups. A typo, so a "?".
    const glue = /^\d([1-7])\s*\/\s*([2348])$/u.exec(m[0]);
    if (
      glue &&
      by?.unit &&
      !inWord &&
      Number(glue[1]) < Number(glue[2]) &&
      !/\d\s*$/u.test(text.slice(0, s[0])) &&
      (kind === "ingredient" || isMeasuredUnit(by.unit))
    ) {
      push(by.span[0], by.span[1], "amount-unread");
      continue;
    }
    if (by && by.unit !== null) continue;
    if (!by && (isTime(s) || isOther(s))) continue;
    const w = nextWord(text, s[1]);
    if (!w) continue;
    const bare = w.word.replace(/\.$/u, "");
    const unknownAt = (at: number) =>
      (kind === "ingredient" ? UNKNOWN_RE : STEP_MEASURE).exec(text.slice(at))?.[0].length ?? 0;
    let unitEnd: number | null = null;
    let reason: GapReason = "amount-unread";
    // "1 1/2 in the sauce": the word "in", not inches; "2 glasses": glasses.
    const notUnit = isUnitWord(w.word) && !unitHere(w.word, text.slice(w.end));
    if (misspeltUnit(w.word) && !(by && by.unit !== null)) {
      unitEnd = w.end;
    } else if (notUnit) {
      // nothing to read
    } else if (isUnitWord(w.word) && !by && (kind === "ingredient" || isMeasured(w.word))) {
      unitEnd = w.end;
    } else if (unknownAt(w.start)) {
      unitEnd = w.start + unknownAt(w.start);
      reason = "unit-unknown";
    } else if (BETWEEN.test(bare)) {
      let at = w.end;
      for (let k = 0; k < 2 && unitEnd === null; k++) {
        const n = nextWord(text, at);
        if (!n) break;
        const nb = n.word.replace(/\.$/u, "");
        // "12 full-sheet crackers": a word made with a hyphen describes the thing.
        if (text[n.start - 1] === "-") break;
        if (
          isUnitWord(n.word) &&
          unitHere(n.word, text.slice(n.end)) &&
          !SHORT.has(nb) &&
          (kind === "ingredient" || isMeasured(n.word))
        ) {
          unitEnd = n.end;
          reason = "word-between";
        } else if (unknownAt(n.start)) {
          unitEnd = n.start + unknownAt(n.start);
          reason = "word-between";
        } else if (BETWEEN.test(nb)) at = n.end;
        else break;
      }
    } else if (kind === "step" && /^more$/iu.test(bare)) {
      const n = nextWord(text, w.end);
      if (n && TIME_WORD.test(n.word.replace(/\.$/u, ""))) {
        unitEnd = n.end;
        reason = "time-unread";
      }
    } else if (TIME_WORD.test(bare) && !isTime(s) && !/^-/u.test(text.slice(s[1]).trimStart())) {
      // "up to 72 hours": longer than any timer, so read but not timed.
      const hours = /^h/iu.test(bare) ? Number(m[0].replace(",", ".")) : 0;
      if (!(hours > 48)) {
        unitEnd = w.end;
        reason = "time-unread";
      }
    }
    // "1 ladleful at a time": a pace, not an amount.
    if (unitEnd !== null && /^[^.;!?]{0,12}?\bat\s+a\s+time\b/iu.test(text.slice(unitEnd)))
      continue;
    if (unitEnd !== null) {
      // The sentence's full stop isn't part of it: "hours.", but "hrs." keeps its own.
      if (text[unitEnd - 1] === "." && /\p{L}{4,}\.$/u.test(text.slice(0, unitEnd))) unitEnd--;
      push(by ? by.span[0] : rangeStart(text, s[0]), unitEnd, reason);
    }
  }

  // 1b. A letter typed for a digit: "Simmer for 1o minutes", "Bake 25 to 3O minutes".
  for (const m of text.matchAll(LETTER_NUMBER)) {
    if (!/[oOlI]/u.test(m[0].replace(/\s*(?:-|–|to|or)\s*\d.*$/u, ""))) continue;
    const w = nextWord(text, m.index + m[0].length);
    if (!w) continue;
    const bare = w.word.replace(/\.$/u, "");
    const time = TIME_WORD.test(bare);
    if (!time && !(isUnitWord(w.word) && unitHere(w.word, text.slice(w.end)) && !SHORT.has(bare)))
      continue;
    let end = w.end;
    if (text[end - 1] === "." && /\p{L}{4,}\.$/u.test(text.slice(0, end))) end--;
    push(rangeStart(text, m.index), end, time ? "time-unread" : "amount-unread");
  }

  // 2. Amounts and times in words Fennl didn't read: "one cup", "eight minutes". Only measuring
  //    units and times, never "cut into four pieces", and not tools, sizes or paces ("a cup
  //    measure", "a quart-size bag", "one cup at a time").
  for (const m of text.matchAll(WORDS_RE)) {
    const s: Span = [m.index, m.index + m[0].length];
    const w = m[1] ?? "";
    const time = TIME_WORD.test(w);
    const measured = isMeasured(w) && w.length > 2 && unitHere(w, text.slice(s[1]));
    if (!time && !measured) continue;
    const lead = (m[0].split(/\s+/u)[0] ?? "").toLowerCase();
    const article = lead === "a" || lead === "an";
    // "a second pan" is the next one.
    if (
      article &&
      !/^an?\s+(?:cup|tablespoon|teaspoon|pound|ounce|quart|pint|lit(?:er|re)|gallon|hour|minute)s?$/iu.test(
        m[0],
      )
    ) {
      continue;
    }
    const after = text.slice(s[1]);
    const before = text.slice(0, s[0]);
    if (
      /^\s*(?:measure|measuring|scoop|or\s+(?:cookie|ice|two|three|so)|-?\s*sized?\b|glass|jars?|bags?|cakes?)/iu.test(
        after,
      ) ||
      /(?:into|back\s+of|the)\s+an?\s*$/iu.test(`${before} `) ||
      /^[^.;!?]{0,30}?\bat\s+a\s+time/iu.test(after)
    ) {
      continue;
    }
    if (
      article &&
      /(?:\b(?:into|onto|using|with|use|by|per|fill|each|of|from|the|back\s+of)|(?<!\b(?:stir|stirring|mix|fold|whisk|beat|add|pour|drizzle|sprinkle|toss|work|knead|blend|swirl|stream)\s)\bin)\s+$/iu.test(
        before,
      )
    ) {
      continue;
    }
    if (times.some((t) => t[0] <= s[0] && t[1] >= s[1])) continue;
    const by = placedBy(s);
    if (by && by.unit !== null) continue;
    if (article && time && isTime(s)) continue;
    push(s[0], s[1], time ? "time-in-words-unread" : "amount-in-words-unread");
  }

  // 3. What Fennl read, contradicted by the words around it: "half" just before it, "and a half"
  //    or "minus 1" just after it, a second, smaller time straight after it ("1 hour, 15 min"
  //    if it weren't joined), "180C" read as cups, a brand read as the amount, a US and a metric
  //    amount read as one, a can's number, or in a step a package's size that would scale.
  const spans = [
    ...read.map((r) => ({ span: r.span, what: "amount" as const, unit: r.unit, role: r.role })),
    ...times.map((t) => ({ span: t, what: "time" as const, unit: null, role: null })),
  ];
  for (const { span, what, unit, role } of spans) {
    const kindOfUnit = unitNamed(unit ?? "")?.kind ?? "";
    if (what === "amount" && kind === "step" && !["volume", "weight"].includes(kindOfUnit))
      continue;
    const before = text.slice(Math.max(0, span[0] - 12), span[0]);
    const after = text.slice(span[1], span[1] + 24);
    const inside = text.slice(span[0], span[1]);
    let start = span[0];
    let end = span[1];
    let doubt = false;
    const halfBefore = /(?:\bhalf|\bquarter|\bthird)\s+(?:of\s+)?$/iu.exec(before);
    const decimalBefore = /\d+[.,]$/u.exec(before);
    const halfAfter =
      /^\s*(?:and\s+(?:a\s+)?(?:half|quarter)\b(?![-\s]+(?:(?:and|&|n)[-\s]+half|sheet|sour|pint))|[-\s]+(?:and\s+)?(?:half|thirds?|quarters?)\b(?![-\s]*(?:(?:and|&|n)[-\s]+half|sheet|sour|pint|moon|inch)))/iu.exec(
        after,
      );
    // "1 cup minus 1 tablespoon": fine when the part taken away is read too.
    const minus = /^\s*(?:minus|less)\s+(?=\d)/iu.exec(text.slice(span[1]));
    if (minus && what === "amount") {
      const at = span[1] + minus[0].length;
      const taken = read.find((r) => r.span[0] === at && r.unit !== null);
      if (!taken) {
        end = at + 1;
        doubt = true;
      }
    }
    if (halfBefore) {
      start -= halfBefore[0].length;
      doubt = true;
    }
    if (decimalBefore) {
      start -= decimalBefore[0].length;
      doubt = true;
    }
    if (halfAfter) {
      end += halfAfter[0].length;
      doubt = true;
    }
    if (what === "time") {
      const hours = /(?:hours?|hrs?\.?)$/iu.test(inside);
      const joined = hours
        ? /^\s*,\s*\d+\s*(?:minutes?|mins?)\b/iu.exec(after)
        : /^\s*(?:to|or|-|–)\s*(?:\d+|an?|one)\s+(?:hours?|hrs?)\b/iu.exec(after);
      if (joined) {
        end += joined[0].length;
        doubt = true;
      }
    } else {
      if (
        unit === "cup" &&
        /^(?:about\s+|approx\.?\s*)?\d{2,3}(?:\s*[-–]\s*\d{2,3})?\s*[cC]\.?$/u.test(inside)
      ) {
        doubt = true;
      }
      if (
        unit === null &&
        /^\s*(?:%|percent\b|-?\s*up\b|-?\s*(?:spice|grain)\b)/iu.test(
          text.slice(span[1], span[1] + 10),
        )
      ) {
        doubt = true;
      }
      if (
        /\b(?:cups?|c\.?|tbsp|tablespoons?|tsp|teaspoons?|lbs?|pounds?|oz|ounces?)\.?\s+\d+(?:\.\d+)?\s*(?:ml|g|grams?|millilit(?:er|re)s?|l|kg)\b/iu.test(
          inside,
        )
      ) {
        doubt = true;
      }
      if (/(?:#|\bno\.?\s*)$/iu.test(before)) doubt = true;
      if (
        kind === "step" &&
        role !== "size" &&
        ((/\(\s*$/u.test(before) &&
          /^[^)]{0,6}\)\s*(?:cans?|jars?|packages?|pkgs?|bags?|boxes?|tins?|cartons?|containers?|bottles?|blocks?)\b/iu.test(
            after,
          )) ||
          /\b\d+\s*[x×]\s*$/u.test(before))
      ) {
        doubt = true;
      }
    }
    if (doubt) {
      for (let k = out.length - 1; k >= 0; k--) {
        const o = out[k];
        if (o && overlaps([o.start, o.end], [start, end])) out.splice(k, 1);
      }
      out.push({
        start,
        end,
        text: text.slice(start, end),
        reason: what === "time" ? "time-misread" : "amount-misread",
      });
    }
  }

  // 4. The parts of a divided amount, written as bare numbers: "6 tablespoons butter, divided (4
  //    for the sauce, 2 for the pan)". Fennl can't tell what they count, so it can't scale them.
  if (kind === "ingredient") {
    const parts = /\bdivided\b[^()[\]]*[([]([^)\]]*)/iu.exec(text);
    if (parts?.[1] !== undefined) {
      const from = (parts.index ?? 0) + parts[0].length - parts[1].length;
      for (const m of parts[1].matchAll(/(?<![\p{L}\p{N}./])\d+(?:\s*\/\s*\d+)?(?=\s+for\b)/gu)) {
        const s: Span = [from + m.index, from + m.index + m[0].length];
        if (!placed(s)) push(s[0], s[1], "amount-unread");
      }
    }
  }

  // 5. An ingredient line where Fennl found no amount at all, but a number is there.
  if (kind === "ingredient") {
    const r = readIngredient(text);
    // "Oven: 350", "Serves: 4": a label that isn't an ingredient; the number is what it says.
    if (
      !r.quantity &&
      !r.unit &&
      read.length === 0 &&
      !/:\s*$/u.test(text) &&
      !NOT_FOOD_LABEL.test(text)
    ) {
      for (const m of text.matchAll(NUMBER_TOKEN)) {
        const s: Span = [m.index, m.index + m[0].length];
        if (s[0] > 0 && /[\p{L}\p{N}]/u.test(text[s[0] - 1] ?? "")) continue;
        // "WD-40", "Clif-2": part of a name.
        if (/\p{L}[‐‑-]$/u.test(text.slice(0, s[0]))) continue;
        if (placed(s)) continue;
        if (out.some((o) => overlaps([o.start, o.end], s))) continue;
        // "1 for the bottom": which one, not how much.
        if (/^\s+for\b/iu.test(text.slice(s[1]))) continue;
        const w = nextWord(text, s[1]);
        // "candy thermometer, 2 heat-safe cooling racks": how many tools, in a list of them.
        // ("Eggs, 2 beaten" is food: its "?" stays.)
        if (w && /(?:,|\band)\s*$/iu.test(text.slice(0, s[0]))) {
          let at = s[1];
          let tool = false;
          for (let k = 0; k < 5 && !tool; k++) {
            const n = nextWord(text, at);
            if (!n) break;
            tool = EQUIPMENT.test(n.word.replace(/\.$/u, ""));
            at = n.end;
          }
          if (tool) continue;
        }
        push(s[0], w ? w.end : s[1], "no-amount");
        break;
      }
    }
  }
  // 6a. A range written backwards, its second number a fraction smaller than the first ("1 1/8
  //     to 1/4 cups"): a typo, most likely "1 1/8 to 1 1/4 cups". Only with "to" or "or": "2 - 1
  //     lb packages" is two packages of a pound each.
  if (kind === "ingredient") {
    const all = amounts;
    const main = all.find((a) => a.role === "main");
    const join =
      main && main.unit === null && main.high === null
        ? /^\s+(?:to|or)\s+/iu.exec(text.slice(main.end))
        : null;
    const next = join && main ? all.find((a) => a.start === main.end + join[0].length) : undefined;
    if (main && next?.unit && next.high === null && next.low < 1 && next.low < main.low) {
      push(main.start, next.end, "amount-unread");
    }
  }
  // 6. A step's time with no unit: "Bake at 350 for 30." Minutes, most likely, but Fennl doesn't
  //    guess.
  if (kind === "step") {
    for (const m of text.matchAll(
      /\bfor\s+(?:about\s+)?(\d+(?:\s*(?:-|–|to|or)\s*\d+)?)(?=\s*(?:[.;!?,](?!\d)|$|\s+(?:then|and|until)\b))/giu,
    )) {
      const start = m.index + m[0].length - (m[1]?.length ?? 0);
      const s: Span = [start, m.index + m[0].length];
      // Only Fennl's own readings count here: "to 35" isn't a temperature after "for 30".
      if (!placedBy(s) && !isTime(s)) push(s[0], s[1], "time-unread");
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * A gap's words as Fennl keeps them for improving its readers (U28): digits replaced, so the
 * record says how something was written without the recipe's own numbers ("N heaping
 * tablespoon", "N:NN").
 */
export const gapShape = (gap: Pick<ReadingGap, "text">): string =>
  gap.text.replace(/\d/gu, "N").replace(/\s+/gu, " ").trim().toLowerCase();
