import { describe, expect, it } from "vitest";
import { stepTimes } from "./cook";
import { amountsWithin, readIngredient, unitNamed } from "./ingredients";
import { CATALOGUE } from "./readingCatalogue.lines";
import { readingGaps } from "./readingGaps";
import { showStep } from "./scale";

// U28: Fennl's readers over the hand-made catalogue of ways recipes write amounts and times
// (readingCatalogue.lines.ts, invented lines only). Every line must be read as a careful cook
// reads it, and no part of a line Fennl reads may show the "?" of a part it couldn't read.

interface Span {
  text: string;
  start: number;
  end: number;
}
interface Amount extends Span {
  low: number;
  high: number | null;
  unit: string | null;
  role: "main" | "alternate" | "size" | "other";
}
interface Time extends Span {
  seconds: number;
  upTo: number | null;
}
interface Expected {
  text: string;
  amounts: Amount[];
  unitOnly: string | null;
  times: Time[];
  ask: Span[];
}

const UNITS: Record<string, string> = {
  tsp: "teaspoon",
  tbsp: "tablespoon",
  floz: "fluid ounce",
  pt: "pint",
  qt: "quart",
  gal: "gallon",
  ml: "milliliter",
  cl: "centiliter",
  dl: "deciliter",
  l: "liter",
  oz: "ounce",
  lb: "pound",
  mg: "milligram",
  g: "gram",
  kg: "kilogram",
  doz: "dozen",
  in: "inch",
  cm: "centimeter",
  pkg: "package",
};
const ROLES: Record<string, Amount["role"]> = {
  main: "main",
  alt: "alternate",
  size: "size",
  other: "other",
};

const num = (s: string) => {
  const [a, b] = s.split("/");
  return b === undefined ? Number(a) : Number(a) / Number(b);
};

/** A line in the catalogue's notation, as its text and what a cook reads in it. */
function parse(source: string): Expected {
  const out: Expected = { text: "", amounts: [], unitOnly: null, times: [], ask: [] };
  const re = /\{([^|}]*)\|([^}]*)\}|<([^|>]*)\|([^>]*)>|\[([^|\]]*)\|([^\]]*)\]|\?\(([^)]*)\)/gu;
  let text = "";
  let at = 0;
  for (const m of source.matchAll(re)) {
    text += source.slice(at, m.index);
    at = m.index + m[0].length;
    const start = text.length;
    const [, amount, spec, time, secs, temperature, , ask] = m;
    if (amount !== undefined) {
      text += amount;
      const words = (spec ?? "").trim().split(/\s+/u);
      const role = words.find((w) => w.startsWith("@"));
      const [q = "", ...unitWords] = words.filter((w) => !w.startsWith("@"));
      const unitText = unitWords.join(" ");
      const unit = unitText ? (UNITS[unitText] ?? unitText.replace(/_/gu, " ")) : null;
      if (q === "_") {
        out.unitOnly = unit;
        continue;
      }
      const [low = "", high] = q.split("-");
      out.amounts.push({
        text: amount,
        start,
        end: start + amount.length,
        low: num(low),
        high: high ? num(high) : null,
        unit,
        role: role ? (ROLES[role.slice(1)] ?? "other") : out.amounts.length ? "other" : "main",
      });
    } else if (time !== undefined) {
      text += time;
      const [low = "", high] = (secs ?? "").split("-");
      out.times.push({
        text: time,
        start,
        end: start + time.length,
        seconds: Number(low),
        upTo: high ? Number(high) : null,
      });
    } else if (temperature !== undefined) {
      text += temperature;
    } else if (ask !== undefined) {
      text += ask;
      out.ask.push({ text: ask, start, end: start + ask.length });
    }
  }
  out.text = text + source.slice(at);
  return out;
}

const close = (a: number, b: number) => Math.abs(a - b) <= 0.011 * Math.max(1, Math.abs(b));
const overlap = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start < b.end && b.start < a.end;

/** What Fennl reads differently from a cook in a line: nothing when it reads it right. */
function problems(kind: "ingredient" | "step", e: Expected): string[] {
  const text = e.text;
  const found: string[] = [];
  const read = kind === "ingredient" ? readIngredient(text) : null;
  const got = read ? read.amounts : amountsWithin(text);
  const times = kind === "step" ? stepTimes(text) : [];
  const used = new Set<number>();
  for (const x of e.amounts) {
    const i = got.findIndex((g, k) => !used.has(k) && overlap(g, x));
    const g = got[i];
    if (!g) {
      found.push(`missed "${x.text}"`);
      continue;
    }
    used.add(i);
    const same =
      close(g.low, x.low) &&
      (x.high === null ? g.high === null : g.high !== null && close(g.high, x.high));
    if (!same) found.push(`"${x.text}" read as ${g.low}${g.high === null ? "" : `-${g.high}`}`);
    else if (g.unit !== x.unit) found.push(`"${x.text}" read as ${g.unit ?? "no unit"}`);
    else if (kind === "ingredient" && g.role !== x.role)
      found.push(`"${x.text}" read as ${g.role}`);
    else if (kind === "step" && x.role === "size") {
      // A package's size in a step never scales.
      let at = 0;
      for (const p of showStep(text, { factor: 2, units: "written" }).pieces) {
        if (p.changed && at <= x.start && x.start < at + p.text.length) {
          found.push(`"${x.text}" would scale`);
        }
        at += p.text.length;
      }
    }
  }
  got.forEach((g, k) => {
    if (used.has(k)) return;
    const unitKind = unitNamed(g.unit ?? "")?.kind;
    // Sizes ("1-inch cubes") never scale; in a step only measured amounts do.
    if (unitKind === "length") return;
    if (kind === "step" && unitKind !== "volume" && unitKind !== "weight") return;
    found.push(`"${text.slice(g.start, g.end)}" read as an amount`);
  });
  if (read && e.unitOnly !== null && !e.amounts.some((a) => a.role === "main")) {
    if (read.unit !== e.unitOnly)
      found.push(`unit ${e.unitOnly} read as ${read.unit ?? "nothing"}`);
  }
  const usedTimes = new Set<number>();
  for (const x of e.times) {
    const i = times.findIndex((t, k) => !usedTimes.has(k) && overlap(t, x));
    const t = times[i];
    if (!t) {
      // Days are longer than any timer.
      if (x.seconds < 86400) found.push(`missed time "${x.text}"`);
      continue;
    }
    usedTimes.add(i);
    if (t.seconds !== x.seconds || (t.upTo ?? null) !== x.upTo) {
      found.push(`time "${x.text}" read as ${t.seconds}${t.upTo ? `-${t.upTo}` : ""} s`);
    }
  }
  times.forEach((t, k) => {
    if (!usedTimes.has(k)) found.push(`"${t.text}" read as a time`);
  });
  return found;
}

const LINES = CATALOGUE.flatMap(({ group, kind, lines }) =>
  lines
    .split("\n")
    .filter((l) => l.trim())
    .map((source) => ({ group, kind, ...parse(source) })),
);

describe("the catalogue of ways recipes write amounts and times", () => {
  it("has its 1,192 lines", () => {
    expect(LINES.length).toBe(1192);
  });

  it("reads every line as a cook reads it", () => {
    const wrong = LINES.flatMap((l) => {
      const p = problems(l.kind, l);
      return p.length ? [`(${l.group}) ${l.text}: ${p.join("; ")}`] : [];
    });
    expect(wrong).toEqual([]);
  });

  it("shows a ? only on the parts Fennl can't read, and on every one of them", () => {
    const wrong = LINES.flatMap((l) => {
      const gaps = readingGaps(l.text, l.kind);
      const extra = gaps.filter((g) => !l.ask.some((a) => overlap(a, g)));
      const missed = l.ask.filter((a) => !gaps.some((g) => overlap(a, g)));
      return [
        ...extra.map((g) => `(${l.group}) ${l.text}: ? on "${g.text}" (${g.reason})`),
        ...missed.map((a) => `(${l.group}) ${l.text}: no ? on "${a.text}"`),
      ];
    });
    expect(wrong).toEqual([]);
  });
});
