import { stepTimes } from "../../../shared/cook";
import { readIngredient } from "../../../shared/ingredients";
import {
  misspeltUnit,
  readingGaps,
  type GapKind,
  type ReadingGap,
} from "../../../shared/readingGaps";

/**
 * The note behind a line's "?" (U28, owner's choices 2026-11-29): what Fennl couldn't read, in
 * one short sentence and what that means, and the most likely change that would fix it as a
 * button ("Change to “1 to 1½ hours”"), never instructions to retype. A change is only offered
 * when Fennl reads the line changed that way (checked here, every time, with the reader's own
 * `readingGaps`): the changed part reads, and nothing new is left unread, so a suggestion can
 * never lead to another "?". When no change is sure, the note only says what Fennl couldn't read.
 */

/** A change to the line that makes it read: `text.slice(from, to)` becomes `insert`. */
export interface GapFix {
  /** What the button shows in quotes: the changed words. */
  shown: string;
  from: number;
  to: number;
  insert: string;
}

export interface GapNote {
  /** Bold: what Fennl couldn't read. */
  title: string;
  /** What it means. */
  body: string;
  /** The most likely change (two only where the words could mean either: "1:30"). */
  fixes: GapFix[];
}

const q = (s: string) => `“${s}”`;
function quoted(parts: readonly string[]): string {
  const all = [...new Set(parts)].map(q);
  if (all.length <= 1) return all[0] ?? "";
  return `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

const BARE_NUMBER = /^[\d\s.,/⁄½¼¾⅓⅔⅛⅜⅝⅞-]+$/u;
const LEADING_NUMBER = /^[\d\s.,/⁄½¼¾⅓⅔⅛⅜⅝⅞-]+/u;
const NUMBER_WORDS: Record<string, string> = {
  a: "1",
  an: "1",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  fifteen: "15",
  twenty: "20",
  thirty: "30",
  forty: "40",
  "forty-five": "45",
  fifty: "50",
  sixty: "60",
  half: "½",
};
const FRACTIONS: Record<string, string> = {
  "1/2": "½",
  "1/3": "⅓",
  "2/3": "⅔",
  "1/4": "¼",
  "3/4": "¾",
  "1/8": "⅛",
};
const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉";

/** The words of the time Fennl reads in `line` over `[from, to)`, if any. */
function timeOver(line: string, from: number, to: number): boolean {
  return stepTimes(line).some((t) => t.start < Math.max(to, from + 1) && from < t.end);
}

/**
 * Whether Fennl reads `text` with `[from, to)` changed to `insert`: the changed part reads (a
 * time where one is wanted), and every part still unread was unread before, elsewhere.
 */
function reads(
  text: string,
  kind: GapKind,
  gaps: readonly ReadingGap[],
  fix: Omit<GapFix, "shown">,
  wantTime: boolean,
): boolean {
  const line = text.slice(0, fix.from) + fix.insert + text.slice(fix.to);
  const end = fix.from + fix.insert.length;
  const shift = fix.insert.length - (fix.to - fix.from);
  const left = readingGaps(line, kind);
  const before = gaps.filter((g) => g.end <= fix.from || g.start >= fix.to);
  const old = left.every((g) => {
    if (g.start < end && fix.from < g.end) return false;
    const at = g.start >= end ? g.start - shift : g.start;
    return before.some((b) => b.start === at && b.text === g.text && b.reason === g.reason);
  });
  if (!old || left.length >= gaps.length) return false;
  return !wantTime || timeOver(line, fix.from, end);
}

/** The first of `tries` Fennl reads (all of them with `every`), as fixes. */
function firstReading(
  text: string,
  kind: GapKind,
  gaps: readonly ReadingGap[],
  tries: readonly Omit<GapFix, "shown">[],
  wantTime: boolean,
  every = false,
): GapFix[] {
  const seen = new Set<string>();
  const good: GapFix[] = [];
  for (const t of tries) {
    const key = `${t.from}:${t.to}:${t.insert}`;
    if (seen.has(key) || text.slice(t.from, t.to) === t.insert) continue;
    seen.add(key);
    if (!reads(text, kind, gaps, t, wantTime)) continue;
    good.push({ ...t, shown: t.insert });
    if (!every) break;
  }
  return good;
}

/**
 * Typos in how a number is written, most likely first: "11/2" for 1½, "1o" or "2O" for 10 or 20,
 * "l5" for 15, "1,5" for 1.5, "1¹⁄₂" for 1½.
 */
function numberTypos(words: string): string[] {
  const out: string[] = [];
  // 1½ typed without its space: "11/2", "21/2", "13/4".
  const glued = words.replace(
    /(^|[^\d/])(\d)([123]\/[2348])(?![\d/])/gu,
    (all, lead: string, whole: string, part: string) =>
      FRACTIONS[part] ? `${lead}${whole}${FRACTIONS[part]}` : all,
  );
  if (glued !== words) out.push(glued);
  // The slash typed a place early: "2/12 hours" for 2½.
  const early = words.replace(
    /(^|[^\d/])(\d)\/1([2348])(?![\d/])/gu,
    (all, lead: string, whole: string, down: string) => {
      const part = FRACTIONS[`1/${down}`];
      return part ? `${lead}${whole}${part}` : all;
    },
  );
  if (early !== words) out.push(early);
  // A letter for a digit: "1o", "2O", "3O", "l5" (an l only first: "1l" is a litre).
  const letters = words.replace(/(?<![\p{L}\d])[lI]?[\dOo]{1,3}(?![\p{L}\d])/gu, (token) =>
    /\d/u.test(token) && /[OolI]/u.test(token)
      ? token.replace(/[Oo]/gu, "0").replace(/^[lI]/u, "1")
      : token,
  );
  if (letters !== words) out.push(letters);
  // A decimal comma: "1,5 hours".
  const comma = words.replace(/(?<![\d,])(\d),(\d)(?![\d,])/gu, "$1.$2");
  if (comma !== words) out.push(comma);
  // Tiny fraction characters: "1¹⁄₂" (the whole number may sit outside the part).
  const tiny = words.replace(
    /([⁰¹²³⁴⁵⁶⁷⁸⁹]+)⁄([₀₁₂₃₄₅₆₇₈₉]+)/gu,
    (_tiny, up: string, down: string) => {
      const top = [...up].map((c) => SUPERSCRIPT.indexOf(c)).join("");
      const bottom = [...down].map((c) => SUBSCRIPT.indexOf(c)).join("");
      return FRACTIONS[`${top}/${bottom}`] ?? ` ${top}/${bottom}`;
    },
  );
  if (tiny !== words) out.push(tiny.trim());
  return out;
}

/** The fixes for one gap's own words written another way. */
const at = (gap: ReadingGap, insert: string) => ({ from: gap.start, to: gap.end, insert });

/** A group of gaps: never empty. */
type Gaps = readonly [ReadingGap, ...ReadingGap[]];

const it = (n: number) => (n > 1 ? "they" : "it");
const itObject = (n: number) => (n > 1 ? "them" : "it");
const noTimer = (n: number) => `So there's no timer for ${itObject(n)}.`;
const noScale = (n: number) => `So ${it(n)} won't change when you scale.`;
const noChange = (n: number) => `So ${it(n)} won't change when you scale or convert.`;

/** Typo fixes for each gap of a group alone (a line's other gaps stay as they are). */
function typoFixes(
  text: string,
  kind: GapKind,
  all: readonly ReadingGap[],
  gaps: Gaps,
  wantTime: boolean,
): GapFix[] {
  if (gaps.length !== 1) return [];
  const gap = gaps[0];
  const tries = numberTypos(gap.text).map((t) => at(gap, t));
  return firstReading(text, kind, all, tries, wantTime);
}

/** "3 tablesoons" → "3 tablespoons": a unit spelt one letter off (shared/readingGaps.ts). */
function spelling(gap: ReadingGap): string | null {
  const word = /(\p{L}+)(\.?)$/u.exec(gap.text);
  const fixed = word ? misspeltUnit(word[1] ?? "") : null;
  return word && fixed ? gap.text.slice(0, word.index) + fixed + (word[2] ?? "") : null;
}

/**
 * "1 1/8 to 1/4 cups" → "1 1/8 to 1 1/4 cups": a range written backwards, most likely missing the
 * whole number of its second end.
 */
function backwards(gap: ReadingGap): string | null {
  const m = /^(\d+)(\s+\d+\/\d+|\s*[½¼¾⅓⅔⅛⅜⅝⅞])(\s+(?:to|or)\s+)(\d+\/\d+|[½¼¾⅓⅔⅛⅜⅝⅞])(.*)$/u.exec(
    gap.text,
  );
  if (!m) return null;
  const space = /^\s/u.test(m[2] ?? "") ? " " : "";
  return `${m[1]}${m[2]}${m[3]}${m[1]}${space}${m[4]}${m[5]}`;
}

function amountUnread(text: string, all: readonly ReadingGap[], gaps: Gaps, kind: GapKind) {
  const n = gaps.length;
  let fixes = typoFixes(text, kind, all, gaps, false);
  if (fixes.length === 0 && n === 1) {
    const tries = [spelling(gaps[0]), backwards(gaps[0])]
      .filter((t): t is string => t !== null)
      .map((t) => at(gaps[0], t));
    fixes = firstReading(text, kind, all, tries, false);
  }
  // Bare numbers ("4" and "3" in a divided amount that comes to more than the whole): nothing
  // Fennl can be sure of, so no change offered.
  if (gaps.every((g) => BARE_NUMBER.test(g.text))) {
    const title = `Fennl can't tell what ${quoted(gaps.map((g) => g.text))} ${n > 1 ? "measure" : "measures"}.`;
    return { title, body: noScale(n), fixes };
  }
  return {
    title: `Fennl can't read ${quoted(gaps.map((g) => g.text))}.`,
    body: noChange(n),
    fixes,
  };
}

/** Cut-short spellings of a measure, and the measure they are: "tablesp". */
const CUT_SHORT: [RegExp, string][] = [[/^tablesp\.?$/iu, "Tbsp"]];

function unitUnknown(text: string, all: readonly ReadingGap[], gaps: Gaps, kind: GapKind) {
  const n = gaps.length;
  const gap = gaps[0];
  const word = gap.text.replace(LEADING_NUMBER, "").trim();
  const number = LEADING_NUMBER.exec(gap.text)?.[0].trim() ?? "";
  const short = n === 1 ? CUT_SHORT.find(([re]) => re.test(word)) : undefined;
  return {
    title: `Fennl can't read ${quoted(gaps.map((g) => g.text))}.`,
    body: noChange(n),
    fixes:
      short && number
        ? firstReading(text, kind, all, [at(gap, `${number} ${short[1]}`)], false)
        : typoFixes(text, kind, all, gaps, false),
  };
}

/** "30 to 35", "30 or 40": a range of bare numbers. */
const NUMBER_RANGE = /^\d[\d\s.,/]*\s(?:to|or)\s+\d[\d.,/]*$/u;
/** Things done for minutes, not hours: "Bake at 350 for 30" is 30 minutes to any cook. */
const MINUTES_VERB =
  /\b(?:bake|baking|simmer|boil|cook|fry|fried|saut[eé]|sear|grill|broil|steam|toast|poach|blanch|roast|microwave|whisk|beat|mix|knead|stir|blend|process|reduce|heat)/iu;
/** Things that can take hours or days: "Marinate for 8 to 12", "Slow cook on low for 6". */
const HOURS_WORDS =
  /\b(?:marinat|brin(?:e|ing)|chill|refrigerat|fridge|soak|slow[\s-]*cook|crock|on\s+(?:low|high)\b|rise|rising|prove|proof|rest|freez|cure|curing|ferment|overnight|dry|dried|dehydrat|smok|braise|stew|steep|sit|stand|cool|set\b)/iu;
/** Things done for seconds: "Microwave for 1:30" is more likely a minute and a half. */
const SECONDS_VERB = /\b(?:microwave|whisk|beat|knead|blend|process|pulse|mix|stir|shake)/iu;

/** The sentence before `at`. */
const sentenceBefore = (text: string, at: number) => /[^.!?]*$/u.exec(text.slice(0, at))?.[0] ?? "";

/**
 * "26?-30 minutes" → "26-30 minutes": a stray character typed inside a range of times.
 */
function strayInRange(text: string, gap: ReadingGap) {
  const m = /^([^\s\p{L}\p{N}.,;:!]+)(\s*[-–]\s*\d+(?:\s+(?:minutes?|mins?|hours?|hrs?)\b)?)/u.exec(
    text.slice(gap.end),
  );
  return m ? { from: gap.start, to: gap.end + m[0].length, insert: gap.text + (m[2] ?? "") } : null;
}

function timeUnread(text: string, all: readonly ReadingGap[], gaps: Gaps, kind: GapKind) {
  const n = gaps.length;
  const title = n > 1 ? "Fennl can't read these times." : "Fennl can't read this time.";
  const typos = typoFixes(text, kind, all, gaps, true);
  if (typos.length > 0 || n !== 1) return { title, body: noTimer(n), fixes: typos };
  const gap = gaps[0];
  const stray = strayInRange(text, gap);
  if (stray) {
    const fixes = firstReading(text, kind, all, [stray], true);
    if (fixes.length > 0) return { title, body: noTimer(1), fixes };
  }
  // "Bake at 350 for 30" or "for 30 to 35": no unit. Minutes only when a cook could read nothing
  // else: something done for minutes (baking, simmering), never something that can take hours
  // (marinating, chilling, rising), and 10 to 90 of them. Otherwise nothing is offered.
  if (!/\p{L}/u.test(gap.text) || NUMBER_RANGE.test(gap.text)) {
    const most = Math.max(...(gap.text.match(/\d+(?:\.\d+)?/gu) ?? ["0"]).map(Number));
    const sentence = sentenceBefore(text, gap.start);
    const minutes =
      most >= 10 &&
      most <= 90 &&
      MINUTES_VERB.test(sentence) &&
      !HOURS_WORDS.test(sentence) &&
      /^(?:\s|[.,;!]|$)/u.test(text.slice(gap.end));
    const fixes = minutes
      ? firstReading(text, kind, all, [at(gap, `${gap.text} minutes`)], true)
      : [];
    return { title: `Fennl can't tell what ${q(gap.text)} measures.`, body: noTimer(1), fixes };
  }
  return { title, body: noTimer(1), fixes: [] };
}

function numberForm(text: string, all: readonly ReadingGap[], gaps: Gaps, kind: GapKind) {
  const n = gaps.length;
  const title = `Fennl can't read ${quoted(gaps.map((g) => g.text))}.`;
  const body = kind === "step" ? noTimer(n) : noScale(n);
  if (n !== 1) return { title, body, fixes: [] };
  const gap = gaps[0];
  const clock = /^(\d{1,2}):([0-5]\d)$/u.exec(gap.text);
  if (clock && kind === "step") {
    // "1:30" could be an hour and a half or a minute and a half: both, for the person to pick.
    // After something done for seconds ("Microwave for 1:30"), the minutes first.
    const [a, b] = [Number(clock[1]), Number(clock[2])];
    const tries = [
      at(gap, `${a} ${a === 1 ? "hour" : "hours"} ${b} minutes`),
      at(gap, `${a} ${a === 1 ? "minute" : "minutes"} ${b} seconds`),
    ];
    if (SECONDS_VERB.test(sentenceBefore(text, gap.start))) tries.reverse();
    return { title, body, fixes: firstReading(text, kind, all, tries, true, true) };
  }
  return { title, body, fixes: typoFixes(text, kind, all, gaps, kind === "step") };
}

/** "one cup" → "1 cup"; null when the first word isn't a number Fennl knows. */
function withNumber(words: string): string | null {
  const m = /^([\p{L}-]+)(\s+.*)?$/u.exec(words);
  const digits = m ? NUMBER_WORDS[(m[1] ?? "").toLowerCase()] : undefined;
  return digits ? `${digits}${m?.[2] ?? ""}` : null;
}

function inWords(
  text: string,
  all: readonly ReadingGap[],
  gaps: Gaps,
  kind: GapKind,
  time: boolean,
) {
  const n = gaps.length;
  const title = time
    ? n > 1
      ? "Fennl can't read these times."
      : "Fennl can't read this time."
    : `Fennl can't read ${quoted(gaps.map((g) => g.text))}.`;
  const body = time ? noTimer(n) : noChange(n);
  const digits = n === 1 ? withNumber(gaps[0].text) : null;
  const fixes = digits ? firstReading(text, kind, all, [at(gaps[0], digits)], time) : [];
  return { title, body, fixes };
}

/** Words that only describe a measure: never a food's own ("2 large eggs" is fine). */
const MEASURE_WORD =
  /^(?:heaping|heaped|rounded|level|scant|generous|good|full|packed|lightly|firmly|loosely|slightly|well|very|extra|healthy)$/iu;

function noAmount(text: string, all: readonly ReadingGap[], gaps: Gaps) {
  const gap = gaps[0];
  const title = `Fennl can't tell how much ${q(gap.text)} is.`;
  const body = noScale(1);
  // "Eggs 2 large" → "2 large eggs".
  const rest = (text.slice(0, gap.start) + " " + text.slice(gap.end))
    .replace(/[\s,:;-]+$/u, "")
    .replace(/^[\s,:;-]+/u, "")
    .replace(/\s+/gu, " ");
  // Only when what's left has no other number, the amount Fennl then reads starts with the
  // underlined number, and the word after it describes the food, not a measure ("Flour 2 heaped"
  // isn't 2 of something called heaped flour).
  const number = LEADING_NUMBER.exec(gap.text)?.[0].trim() ?? "";
  const after = gap.text.slice(number.length).trim().split(/\s+/u)[0] ?? "";
  // ("Tablepsoons 2 butter" is a typo in its unit, not a food to move.)
  const misspelt = rest.split(/\s+/u).some((w) => misspeltUnit(w.replace(/[^\p{L}]/gu, "")));
  if (gaps.length === 1 && all.length === 1 && rest && number && !/\d/u.test(rest) && !misspelt) {
    if (!MEASURE_WORD.test(after)) {
      const line = `${gap.text} ${rest.charAt(0).toLowerCase()}${rest.slice(1)}`;
      const main = readIngredient(line).amounts.find((a) => a.role === "main");
      if (main?.start === 0 && main.end >= number.length && line.startsWith(number)) {
        const fixes = firstReading(
          text,
          "ingredient",
          all,
          [{ from: 0, to: text.length, insert: line }],
          false,
        );
        return { title, body, fixes };
      }
    }
  }
  return { title, body, fixes: typoFixes(text, "ingredient", all, gaps, false) };
}

/** The note for a line's gaps: one part per kind of gap, in the order they're written. */
export function gapNotes(text: string, gaps: readonly ReadingGap[], kind: GapKind): GapNote[] {
  const groups = new Map<ReadingGap["reason"], Gaps>();
  for (const gap of gaps) groups.set(gap.reason, [...(groups.get(gap.reason) ?? []), gap] as Gaps);
  return [...groups].map(([reason, group]): GapNote => {
    switch (reason) {
      case "amount-unread":
        return amountUnread(text, gaps, group, kind);
      case "unit-unknown":
        return unitUnknown(text, gaps, group, kind);
      case "word-between":
        return {
          title: `Fennl can't read ${quoted(group.map((g) => g.text))}.`,
          body: noChange(group.length),
          fixes: typoFixes(text, kind, gaps, group, false),
        };
      case "time-unread":
        return timeUnread(text, gaps, group, kind);
      case "number-form":
        return numberForm(text, gaps, group, kind);
      case "amount-in-words-unread":
        return inWords(text, gaps, group, kind, false);
      case "time-in-words-unread":
        return inWords(text, gaps, group, kind, true);
      case "no-amount":
        return noAmount(text, gaps, group);
      case "amount-misread":
        return {
          title: `Fennl isn't sure it read ${quoted(group.map((g) => g.text))} right.`,
          body: "So check it after you scale.",
          fixes: typoFixes(text, kind, gaps, group, false),
        };
      case "time-misread":
        return {
          title: `Fennl isn't sure it read ${quoted(group.map((g) => g.text))} right.`,
          body: group.length > 1 ? "So check their timers." : "So check its timer.",
          fixes: typoFixes(text, kind, gaps, group, true),
        };
    }
  });
}

/** The line with a fix made. */
export const withFix = (text: string, fix: Pick<GapFix, "from" | "to" | "insert">) =>
  text.slice(0, fix.from) + fix.insert + text.slice(fix.to);

/** A fix's button: "Change to “1 to 1½ hours”". */
export const fixLabel = (fix: GapFix) => `Change to ${q(fix.shown)}`;

/** The note as one sentence run, for screen readers. */
export const noteText = (notes: readonly GapNote[]) =>
  notes
    .map((n) =>
      [
        n.title,
        n.body,
        ...(n.fixes.length > 0
          ? [`Fennl suggests ${n.fixes.map((f) => q(f.shown)).join(" or ")}.`]
          : []),
      ].join(" "),
    )
    .join(" ");
