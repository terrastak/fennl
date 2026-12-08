// Cook mode (phase F5): the times a step gives, so tapping "bake 25 minutes" starts a 25-minute
// timer. Nothing here is stored: it's worked out on display from the recipe as written. The
// ingredients each step uses are in shared/stepIngredients.ts (U16).

import { shortTimerName } from "./timerNames";

// Number words a time can be written in: "twenty-five minutes", "an hour and a half".
const WORDS: Record<string, number> = {
  a: 1,
  an: 1,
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
  ninety: 90,
};
const TENS = "twenty|thirty|forty|fifty";
const ONES = "one|two|three|four|five|six|seven|eight|nine";

const FRACTIONS: Record<string, number> = {
  "½": 0.5,
  "¼": 0.25,
  "¾": 0.75,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
};
const G = "[½¼¾⅓⅔]";

/** A number of a time at `at`: "1 1/2", "1-1/2", "1.5", "1½", "twenty-five", "half an". */
const QUANTITY = new RegExp(
  [
    String.raw`(?<mixed>\d+)(?:\s+|\s*[-‐‑]\s*)(?<mnum>\d)\/(?<mden>\d)(?![\d/])`,
    `(?<whole>\\d+)?\\s*(?<glyph>${G})`,
    String.raw`(?<fnum>\d+)\/(?<fden>\d+)`,
    String.raw`(?<decimal>\d*\.\d+)`,
    String.raw`(?<int>\d+)`,
    // "half an hour", "a half hour", "half hour"
    String.raw`(?<half>(?:an?\s+)?half(?:\s+an?)?)(?=\s)`,
    // "a quarter of an hour", "a quarter hour", "three-quarters of an hour"
    String.raw`(?<quarter>(?:an?\s+|one\s+)?quarter(?:\s+of)?(?:\s+an?)?)(?=\s)`,
    String.raw`(?<threeq>three[-‐‑\s]quarters(?:\s+of)?(?:\s+an?)?)(?=\s)`,
    String.raw`(?<couple>a\s+couple(?:\s+of)?)(?=\s)`,
    String.raw`(?<another>another)(?=\s)`,
    `(?<compound>(?:${TENS})[-‐‑\\s](?:${ONES}))(?![\\p{L}])`,
    `(?<word>${Object.keys(WORDS)
      .sort((a, b) => b.length - a.length)
      .join("|")})(?![\\p{L}\\p{N}-])`,
  ].join("|"),
  "iuy",
);

interface Quantity {
  value: number;
  end: number;
  /** "a", "an", "another", "half an": only a time when a unit follows straight away. */
  article: boolean;
}

function quantity(text: string, at: number): Quantity | null {
  QUANTITY.lastIndex = at;
  const m = QUANTITY.exec(text);
  const g = m?.groups;
  if (!m || !g) return null;
  let value: number | null = null;
  let article = false;
  if (g.mixed !== undefined) {
    const num = Number(g.mnum);
    const den = Number(g.mden);
    if (den === 0 || num >= den) return null;
    value = Number(g.mixed) + num / den;
  } else if (g.glyph !== undefined) value = Number(g.whole ?? 0) + (FRACTIONS[g.glyph] ?? 0);
  else if (g.fnum !== undefined) {
    // "1/2 hour"; "2/12 hours" is a slip for 2 1/2, so not a time.
    const den = Number(g.fden);
    if (den === 0 || den > 8 || Number(g.fnum) >= den) return null;
    value = Number(g.fnum) / den;
  } else if (g.decimal !== undefined) value = Number(g.decimal);
  else if (g.int !== undefined) value = Number(g.int);
  else if (g.half !== undefined) {
    value = 0.5;
    article = true;
  } else if (g.quarter !== undefined || g.threeq !== undefined) {
    value = g.quarter !== undefined ? 0.25 : 0.75;
    article = true;
  } else if (g.couple !== undefined) value = 2;
  else if (g.another !== undefined) {
    value = 1;
    article = true;
  } else if (g.compound !== undefined) {
    const [tens, ones] = g.compound.toLowerCase().split(/[-‐‑\s]/u);
    value = (WORDS[tens ?? ""] ?? 0) + (WORDS[ones ?? ""] ?? 0);
  } else if (g.word !== undefined) {
    const w = g.word.toLowerCase();
    value = WORDS[w] ?? null;
    article = w === "a" || w === "an";
  }
  if (value === null || !Number.isFinite(value)) return null;
  let end = at + m[0].length;
  // "two and a half hours", "1 and 1/2 hours": the half before the unit.
  if (!article && g.half === undefined && g.quarter === undefined && g.threeq === undefined) {
    const half = /^\s+and\s+(?:a\s+half|one[-‐‑\s]half|1\/2|½)(?![\p{L}])/iu.exec(text.slice(end));
    if (half) {
      value += 0.5;
      end += half[0].length;
    }
  }
  return { value, end, article };
}

/** A unit of time at `at`, and how many seconds are in one. */
function timeUnit(
  text: string,
  at: number,
): { seconds: number; end: number; short: boolean } | null {
  const m = /^(hours?|hrs?|minutes?|mins?|seconds?|secs?)(?![\p{L}])/iu.exec(text.slice(at));
  if (m) {
    const w = (m[1] ?? "").toLowerCase();
    return {
      seconds: w.startsWith("h") ? 3600 : w.startsWith("m") ? 60 : 1,
      end: at + m[0].length,
      short: /^(?:hrs?|mins?|secs?)$/.test(w),
    };
  }
  // "1h30", "1 h 30 min": an hour written as a letter, only before its minutes.
  const h = /^h(?=\s*\d)/iu.exec(text.slice(at));
  if (h) return { seconds: 3600, end: at + 1, short: true };
  return null;
}

/** One time, "1 hour", "5 more minutes", "half an hour", "an hour and a half", "1 hr. 15 min.". */
function single(
  text: string,
  at: number,
): { seconds: number; end: number; unit: number; low: number } | null {
  const q = quantity(text, at);
  if (!q) return null;
  let i = q.end;
  // "5 more minutes", "a further 5 minutes" is read from the 5.
  const more = /^\s+(?:more|further|additional|extra)(?=\s)/iu.exec(text.slice(i));
  if (more && !q.article) i += more[0].length;
  const gap = /^\s*/u.exec(text.slice(i))?.[0] ?? "";
  if (q.article && gap.length === 0) return null;
  const u = timeUnit(text, i + gap.length);
  if (!u) return null;
  // "a second time" is the next go, not a second.
  if (q.article && q.value === 1 && u.seconds === 1) return null;
  let seconds = q.value * u.seconds;
  let end = u.end;
  // "an hour and a half", "1 hour and a half".
  const half = /^\s+and\s+a\s+half(?![\p{L}])/iu.exec(text.slice(end));
  if (half && Number.isInteger(q.value)) {
    seconds += u.seconds / 2;
    end += half[0].length;
  }
  // The smaller part: "1 hour 15 minutes", "1 hour, 15 minutes", "1 hr. 15 min.", "1h30".
  if (u.seconds > 1 && !half) {
    const dot = u.short && text[end] === "." ? 1 : 0;
    const join = /^\s*(?:,\s*|and\s+)?/iu.exec(text.slice(end + dot))?.[0] ?? "";
    const from = end + dot + join.length;
    const part = quantity(text, from);
    if (part && !part.article && /^\d/u.test(text.slice(from))) {
      const g2 = /^\s*/u.exec(text.slice(part.end))?.[0] ?? "";
      const u2 = timeUnit(text, part.end + g2.length);
      const letter = u.seconds === 3600 && text[end - 1]?.toLowerCase() === "h";
      if (u2 && u2.seconds < u.seconds) {
        seconds += part.value * u2.seconds;
        end = u2.end;
      } else if (letter && /^m(?![\p{L}])/iu.test(text.slice(part.end + g2.length))) {
        // "1h 30m".
        seconds += part.value * 60;
        end = part.end + g2.length + 1;
      } else if (letter && !u2) {
        // "1h30": minutes with no unit after them.
        seconds += part.value * 60;
        end = part.end;
      }
    }
  }
  return { seconds, end, unit: u.seconds, low: q.value };
}

const RANGE = /^\s*(?:to|[-‐‑–—]|or)\s*/iu;

/** A time at `at`, with a range's top: "25 to 30 minutes", "45 minutes to 1 hour". */
function timeAt(text: string, at: number): { seconds: number; upTo?: number; end: number } | null {
  // "2 to 3 minutes", "5-7 more minutes": two numbers sharing a unit.
  const q1 = quantity(text, at);
  // "30 (or 35) minutes".
  if (q1 && !q1.article) {
    const open = /^\s*\(\s*(?:or|to|[-‐‑–—])\s*/iu.exec(text.slice(q1.end));
    const q2 = open ? quantity(text, q1.end + open[0].length) : null;
    const close = q2 ? /^\s*\)\s*/u.exec(text.slice(q2.end)) : null;
    const u = q2 && close ? timeUnit(text, q2.end + close[0].length) : null;
    if (q2 && !q2.article && u && q2.value > q1.value) {
      return { seconds: q1.value * u.seconds, upTo: q2.value * u.seconds, end: u.end };
    }
  }
  if (q1 && !q1.article) {
    const r = RANGE.exec(text.slice(q1.end));
    if (r) {
      const second = single(text, q1.end + r[0].length);
      if (second && second.low > q1.value) {
        return { seconds: q1.value * second.unit, upTo: second.seconds, end: second.end };
      }
    }
  }
  const first = single(text, at);
  if (!first) return null;
  // "a minute or two", "an hour or two".
  const orTwo = /^\s+or\s+(two|three)(?![\p{L}])/iu.exec(text.slice(first.end));
  if (orTwo && first.low === 1) {
    return {
      seconds: first.seconds,
      upTo: (WORDS[(orTwo[1] ?? "").toLowerCase()] ?? 2) * first.unit,
      end: first.end + orTwo[0].length,
    };
  }
  // "45 minutes to 1 hour", "30 seconds to 1 minute", "1 hour to 1 hour 10 minutes".
  const r = RANGE.exec(text.slice(first.end));
  if (r) {
    const second = single(text, first.end + r[0].length);
    if (second && second.seconds > first.seconds) {
      return { seconds: first.seconds, upTo: second.seconds, end: second.end };
    }
  }
  return { seconds: first.seconds, end: first.end };
}

/** Where a time can start: a number, or a word one can be written in, at the start of a word. */
const STARTS = new RegExp(
  `(?<![\\p{L}\\p{N}./⁄])(?:[\\d½¼¾⅓⅔]|(?:another|half|quarter|${Object.keys(WORDS).join("|")})(?![\\p{L}\\p{N}]))`,
  "giu",
);

/** A time a step gives, where it's written, and how long a timer for it runs. */
export interface StepTime {
  start: number;
  end: number;
  /** As written: "25 to 30 minutes". */
  text: string;
  /** The timer's length, in seconds: the low end of a range ("check at 25"). */
  seconds: number;
  /** A range's high end, in seconds ("25 to 30 minutes": 30 minutes); absent for one time. */
  upTo?: number;
}

/**
 * Every time a step gives: "bake 25 to 30 minutes", "1 hour 15 minutes", "5 more minutes", "half
 * an hour", "an hour and a half", "1.5 hours", "45 minutes to 1 hour", "twenty-five minutes" (U28).
 */
export function stepTimes(text: string): StepTime[] {
  const times: StepTime[] = [];
  const starts = new RegExp(STARTS.source, STARTS.flags);
  for (let m = starts.exec(text); m; m = starts.exec(text)) {
    const i = m.index;
    const t = timeAt(text, i);
    if (!t || t.seconds < 1 || t.seconds > 48 * 3600) {
      starts.lastIndex = i + 1;
      continue;
    }
    times.push({
      start: i,
      end: t.end,
      text: text.slice(i, t.end),
      seconds: Math.round(t.seconds),
      ...(t.upTo && t.upTo > t.seconds ? { upTo: Math.round(t.upTo) } : {}),
    });
    starts.lastIndex = t.end;
  }
  return times;
}

/**
 * A timer's name from its step (owner's choice 2026-10-29, as the earlier Fennl named them):
 * what the step does around the time, "Bake" for "Bake for 9-11 minutes.", "Bake until golden"
 * for "Bake 25 minutes or until golden", "Rest" for "…, then rest 5 minutes", shortened to what
 * it's for (`shortTimerName`, U38): "Simmer" for "Add 2 cups water and simmer for 18 minutes".
 */
export function timerName(stepText: string, time: StepTime, times = stepTimes(stepText)): string {
  const tidy = (words: string) =>
    words
      .replace(/^\s*(?:--+|[–—,:;])+\s*/u, "")
      .replace(/\s*(?:--+|[–—,:;])+\s*$/u, "")
      .replace(/\s+/g, " ")
      .trim();
  // Only this sentence, and only after a time before it in the step.
  const earlier = times.filter((t) => t.end <= time.start).at(-1);
  let before = stepText.slice(earlier?.end ?? 0, time.start);
  before = before.slice(Math.max(...[".", "!", "?", ";"].map((c) => before.lastIndexOf(c))) + 1);
  before = tidy(
    before
      .replace(/^[\s,]*(?:(?:and|then)\s+)*/iu, "")
      .replace(/(?:,?\s*(?:for|about|approximately|around|up to|another|a further))+\s*$/iu, ""),
  );
  const after = tidy(stepText.slice(time.end));
  const until = /^(?:or\s+)?((?:until|when|once)\b[^.!?,;]*)/iu.exec(after)?.[1];
  let name = until ? tidy(`${before} ${until}`) : before;
  if (!name) name = tidy(after.split(/[.!?](?:\s|$)/u, 1)[0] ?? "") || tidy(stepText) || "Timer";
  // Only what's needed to know what it's for (U38): "Bake until browned".
  // A name of only brackets or symbols ("(" from "1 hour (about 10 minutes per pound)"): the
  // time before it in the step names it, else the step's first sentence.
  const short = shortTimerName(name);
  if (!short && earlier) return timerName(stepText, earlier, times);
  name =
    short ||
    shortTimerName(
      tidy(stepText.replace(/^\s*\d+[a-z]?\.\s+/iu, "").split(/[.!?](?:\s|$)/u, 1)[0] ?? ""),
    ) ||
    "Timer";
  name = name.charAt(0).toUpperCase() + name.slice(1);
  return name.length > 60 ? `${name.slice(0, 57).trimEnd()}…` : name;
}

/** A timer's time left, as a clock: "24:59", "1:05:00". */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(rest)}` : `${m}:${two(rest)}`;
}

/** A length of time in words: "25 minutes", "1 hour 15 minutes", "30 seconds". */
export function durationText(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const part = (n: number, one: string) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);
  return (
    [h ? part(h, "hour") : "", m ? part(m, "minute") : "", s ? part(s, "second") : ""]
      .filter(Boolean)
      .join(" ") || "0 seconds"
  );
}
