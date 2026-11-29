import { stepTimes } from "../../../shared/cook";
import { readIngredient } from "../../../shared/ingredients";
import { readingGaps, type GapKind, type ReadingGap } from "../../../shared/readingGaps";

/**
 * The words of the note behind a line's "?" (U28, owner's choice 2026-11-29): what Fennl couldn't
 * read, what that means, and how to write it so Fennl can, where there's a way. A suggested
 * wording is only offered when Fennl reads the line written that way without a gap (checked here,
 * every time), so a suggestion can never lead to another "?".
 */

export interface GapNote {
  /** Bold: what Fennl couldn't read. */
  title: string;
  /** What it means, and how to write it. */
  body: string;
}

const q = (s: string) => `“${s}”`;
function quoted(parts: readonly string[]): string {
  const all = [...new Set(parts)].map(q);
  if (all.length <= 1) return all[0] ?? "";
  return `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

const BARE_NUMBER = /^[\d\s.,/⁄½¼¾⅓⅔⅛⅜⅝⅞-]+$/u;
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
const FRACTIONS: Record<string, string> = { "1/2": "½", "1/3": "⅓", "1/4": "¼", "1/8": "⅛" };
const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉";

interface Suggestion {
  /** What the note shows in quotes. */
  shown: string;
  /** The whole line written that way, to check Fennl reads it. */
  line: string;
}

/** The line with `gap` written as `shown` instead. */
const rewrite = (text: string, gap: ReadingGap, shown: string): Suggestion => ({
  shown,
  line: text.slice(0, gap.start) + shown + text.slice(gap.end),
});

/** Whether Fennl reads a rewritten line fully (no gap, and a time where one is expected). */
function readsFully(line: string, kind: GapKind, wantTime: boolean): boolean {
  if (readingGaps(line, kind).length > 0) return false;
  return !wantTime || stepTimes(line).length > 0;
}

/** The unit as the line writes it, for a bare number in brackets: "Tbsp" in "3 Tbsp butter". */
function unitAsWritten(text: string): string | null {
  const main = readIngredient(text).amounts.find((a) => a.role === "main" && a.unit);
  if (!main) return null;
  const written = text
    .slice(main.start, main.end)
    .replace(/^[\d\s.,/⁄½¼¾⅓⅔⅛⅜⅝⅞-]+/u, "")
    .trim();
  return written || null;
}

/** A group of gaps: never empty. */
type Gaps = readonly [ReadingGap, ...ReadingGap[]];

const it = (n: number) => (n > 1 ? "they" : "it");
const itObject = (n: number) => (n > 1 ? "them" : "it");

function amountUnread(text: string, gaps: Gaps, kind: GapKind): GapNote {
  const n = gaps.length;
  if (gaps.every((g) => BARE_NUMBER.test(g.text))) {
    const title = `Fennl can't tell what ${quoted(gaps.map((g) => g.text))} ${n > 1 ? "measure" : "measures"}.`;
    let body = `So ${it(n)} won't change when you scale.`;
    const unit = kind === "ingredient" ? unitAsWritten(text) : null;
    if (unit) {
      // "2 for the pan, 1 for the crust" → "2 Tbsp for the pan, 1 Tbsp for the crust".
      const first = gaps[0];
      const last = gaps[gaps.length - 1] ?? first;
      const endAt = (from: number) => {
        const m = /[,;)]/u.exec(text.slice(from));
        return m ? from + m.index : text.length;
      };
      const stretch = { ...first, end: endAt(last.end) };
      let shown = text.slice(first.start, stretch.end);
      for (const g of [...gaps].reverse()) {
        const at = g.end - first.start;
        shown = `${shown.slice(0, at)} ${unit}${shown.slice(at)}`;
      }
      const s = rewrite(text, stretch, shown.trim());
      if (readsFully(s.line, kind, false)) {
        body += ` Written as ${q(s.shown)}, Fennl can read ${itObject(n)}.`;
      }
    }
    return { title, body };
  }
  return {
    title: `Fennl can't read ${quoted(gaps.map((g) => g.text))}.`,
    body: `So ${it(n)} won't change when you scale or convert.`,
  };
}

/** The measures Fennl has no unit for (shared/readingGaps.ts), one of each. */
const SINGULAR: Record<string, string> = {
  ladles: "ladle",
  ladlefuls: "ladleful",
  spoonfuls: "spoonful",
  glasses: "glass",
  mugs: "mug",
  dashfuls: "dashful",
  fistfuls: "fistful",
};

function unitUnknown(text: string, gaps: Gaps, kind: GapKind): GapNote {
  const n = gaps.length;
  const words = gaps
    .map((g) =>
      g.text
        .replace(/^[\d\s.,/⁄½¼¾⅓⅔⅛⅜⅝⅞-]+/u, "")
        .replace(/\.$/u, "")
        .toLowerCase(),
    )
    .map((w) => SINGULAR[w] ?? w);
  const body = `So ${it(n)} won't change when you scale or convert.`;
  const gap = gaps[0];
  const number = /^[\d\s.,/⁄½¼¾⅓⅔⅛⅜⅝⅞-]+/u.exec(gap.text)?.[0].trim() ?? "1";
  const offer = (tries: string[], lead: string) => {
    const good = tries
      .map((t) => rewrite(text, gap, t))
      .filter((s) => readsFully(s.line, kind, false));
    return n === 1 && good.length === tries.length
      ? ` ${lead} ${good.map((s) => q(s.shown)).join(" or ")}, Fennl can read it.`
      : "";
  };
  if (words.some((w) => w === "tablesp")) {
    return {
      title: `Fennl can't read ${quoted(gaps.map((g) => g.text))}.`,
      body: body + offer([`${number} Tbsp`], "Written as"),
    };
  }
  const title = `Fennl doesn't know how much ${[...new Set(words)].map((w) => `a ${w}`).join(" or ")} is.`;
  if (words.every((w) => w === "spoonful")) {
    return { title, body: body + offer([`${number} tsp`, `${number} Tbsp`], "Written as") };
  }
  return { title, body: `${body} Written in a measure such as cups or ml, Fennl can read it.` };
}

/** "30 to 35", "30 or 40": a range of bare numbers. */
const NUMBER_RANGE = /^\d[\d\s.,/]*\s(?:to|or)\s+\d[\d.,/]*$/u;

function timeUnread(text: string, gaps: Gaps, kind: GapKind): GapNote {
  const n = gaps.length;
  const body = `So there's no timer for ${itObject(n)}.`;
  if (n === 1) {
    const gap = gaps[0];
    // "1 to 11/2 hours": 1½ typed without its space.
    const typo = /(\d)(1\/[2348])(?!\d)/u.exec(gap.text);
    if (typo) {
      const meant = `${typo[1] ?? ""}${FRACTIONS[typo[2] ?? ""] ?? typo[2] ?? ""}`;
      const fixed = gap.text.replace(typo[0], meant);
      const s = rewrite(text, gap, fixed);
      if (readsFully(s.line, kind, true)) {
        return {
          title: "Fennl can't read this time.",
          body: `${body} If ${q(typo[0])} means ${meant}, written as ${q(s.shown)}, Fennl can read it.`,
        };
      }
    }
    // "Bake at 350 for 30" or "for 30 to 35": no unit.
    if (!/\p{L}/u.test(gap.text) || NUMBER_RANGE.test(gap.text)) {
      const s = rewrite(text, gap, `${gap.text} minutes`);
      return {
        title: `Fennl can't tell what ${q(gap.text)} measures.`,
        body: readsFully(s.line, kind, true)
          ? `${body} If it means minutes, written as ${q(s.shown)}, Fennl can read it.`
          : body,
      };
    }
  }
  return { title: n > 1 ? "Fennl can't read these times." : "Fennl can't read this time.", body };
}

function numberForm(text: string, gaps: Gaps, kind: GapKind): GapNote {
  const n = gaps.length;
  const title = `Fennl can't read ${quoted(gaps.map((g) => g.text))}.`;
  const body =
    kind === "step"
      ? `So there's no timer for ${itObject(n)}.`
      : `So ${it(n)} won't change when you scale.`;
  if (n !== 1) return { title, body };
  const gap = gaps[0];
  const tries: string[] = [];
  const clock = /^(\d{1,2}):([0-5]\d)$/u.exec(gap.text);
  if (clock && kind === "step") {
    const [a, b] = [Number(clock[1]), Number(clock[2])];
    tries.push(
      `${a} ${a === 1 ? "hour" : "hours"} ${b} minutes`,
      `${a} ${a === 1 ? "minute" : "minutes"} ${b} seconds`,
    );
  }
  const tiny = /([⁰¹²³⁴⁵⁶⁷⁸⁹]+)⁄([₀₁₂₃₄₅₆₇₈₉]+)/u.exec(gap.text);
  if (tiny) {
    const up = [...(tiny[1] ?? "")].map((c) => SUPERSCRIPT.indexOf(c)).join("");
    const down = [...(tiny[2] ?? "")].map((c) => SUBSCRIPT.indexOf(c)).join("");
    tries.push(gap.text.replace(tiny[0], ` ${up}/${down}`).replace(/\s+/gu, " ").trim());
  }
  const good = tries
    .map((t) => rewrite(text, gap, t))
    .filter((s) => readsFully(s.line, kind, kind === "step"));
  if (good.length === 0) return { title, body };
  return {
    title,
    body: `${body} Written as ${good.map((s) => q(s.shown)).join(" or ")}, Fennl can read it.`,
  };
}

/** "one cup" → "1 cup"; null when the first word isn't a number Fennl knows. */
function withNumber(words: string): string | null {
  const m = /^([\p{L}-]+)(\s+.*)?$/u.exec(words);
  const digits = m ? NUMBER_WORDS[(m[1] ?? "").toLowerCase()] : undefined;
  return digits ? `${digits}${m?.[2] ?? ""}` : null;
}

function inWords(text: string, gaps: Gaps, kind: GapKind, time: boolean): GapNote {
  const n = gaps.length;
  const title = time
    ? n > 1
      ? "Fennl can't read these times."
      : "Fennl can't read this time."
    : `Fennl can't read ${quoted(gaps.map((g) => g.text))}.`;
  const body = time
    ? `So there's no timer for ${itObject(n)}.`
    : `So ${it(n)} won't change when you scale or convert.`;
  if (n === 1) {
    const gap = gaps[0];
    const digits = withNumber(gap.text);
    if (digits) {
      const s = rewrite(text, gap, digits);
      if (readsFully(s.line, kind, time)) {
        return { title, body: `${body} Written as ${q(s.shown)}, Fennl can read it.` };
      }
    }
  }
  return { title, body };
}

/** Words that only describe a measure: never a food's own ("2 large eggs" is fine). */
const MEASURE_WORD =
  /^(?:heaping|heaped|rounded|level|scant|generous|good|full|packed|lightly|firmly|loosely|slightly|well|very|extra|healthy)$/iu;

function noAmount(text: string, gaps: Gaps): GapNote {
  const gap = gaps[0];
  const title = `Fennl can't tell how much ${q(gap.text)} is.`;
  const body = "So it won't change when you scale.";
  // "Eggs 2 large" → "2 large eggs".
  const rest = (text.slice(0, gap.start) + " " + text.slice(gap.end))
    .replace(/[\s,:;-]+$/u, "")
    .replace(/^[\s,:;-]+/u, "")
    .replace(/\s+/gu, " ");
  // Only when what's left has no other number, the amount Fennl then reads starts with the
  // underlined number, and the word after it describes the food, not a measure ("Flour 2 heaped"
  // isn't 2 of something called heaped flour).
  const number = /^[\d\s.,/⁄½¼¾⅓⅔⅛⅜⅝⅞-]+/u.exec(gap.text)?.[0].trim() ?? "";
  const after = gap.text.slice(number.length).trim().split(/\s+/u)[0] ?? "";
  if (rest && number && !/\d/u.test(rest) && !MEASURE_WORD.test(after)) {
    const line = `${gap.text} ${rest.charAt(0).toLowerCase()}${rest.slice(1)}`;
    const main = readIngredient(line).amounts.find((a) => a.role === "main");
    if (
      readsFully(line, "ingredient", false) &&
      main?.start === 0 &&
      main.end >= number.length &&
      line.startsWith(number)
    ) {
      return {
        title,
        body: `${body} Written with the amount first, as ${q(line)}, Fennl can read it.`,
      };
    }
  }
  return { title, body };
}

function wordBetween(text: string, gaps: Gaps, kind: GapKind): GapNote {
  const n = gaps.length;
  const title = `Fennl can't read ${quoted(gaps.map((g) => g.text))}.`;
  const body = `So ${it(n)} won't change when you scale or convert.`;
  if (n !== 1) return { title, body };
  // "1 very full cup": the words between the number and the measure.
  const gap = gaps[0];
  const m = /^([\d\s.,/⁄½¼¾⅓⅔⅛⅜⅝⅞-]+)(.+?)\s+(\S+)$/u.exec(gap.text);
  if (!m) return { title, body };
  const s = rewrite(text, gap, `${(m[1] ?? "").trim()} ${m[3] ?? ""}`);
  if (!readsFully(s.line, kind, false)) return { title, body };
  return {
    title,
    body: `${body} Written without ${q((m[2] ?? "").trim())} between the number and the measure, Fennl can read it.`,
  };
}

/** The note for a line's gaps: one part per kind of gap, in the order they're written. */
export function gapNotes(text: string, gaps: readonly ReadingGap[], kind: GapKind): GapNote[] {
  const groups = new Map<ReadingGap["reason"], Gaps>();
  for (const gap of gaps) groups.set(gap.reason, [...(groups.get(gap.reason) ?? []), gap] as Gaps);
  return [...groups].map(([reason, group]) => {
    switch (reason) {
      case "amount-unread":
        return amountUnread(text, group, kind);
      case "unit-unknown":
        return unitUnknown(text, group, kind);
      case "word-between":
        return wordBetween(text, group, kind);
      case "time-unread":
        return timeUnread(text, group, kind);
      case "number-form":
        return numberForm(text, group, kind);
      case "amount-in-words-unread":
        return inWords(text, group, kind, false);
      case "time-in-words-unread":
        return inWords(text, group, kind, true);
      case "no-amount":
        return noAmount(text, group);
      case "amount-misread":
        return {
          title: `Fennl isn't sure it read ${quoted(group.map((g) => g.text))} right.`,
          body: "So check it after you scale.",
        };
      case "time-misread":
        return {
          title: `Fennl isn't sure it read ${quoted(group.map((g) => g.text))} right.`,
          body: group.length > 1 ? "So check their timers." : "So check its timer.",
        };
    }
  });
}

/** The note as one sentence run, for screen readers. */
export const noteText = (notes: readonly GapNote[]) =>
  notes.map((n) => `${n.title} ${n.body}`).join(" ");
