import { stepTimes } from "../../../shared/cook";
import { readingGaps, type ReadingGap } from "../../../shared/readingGaps";
import { noteHeading, noteLines } from "../../../shared/noteLines";
import type { NoteLink, WordLink } from "../../../shared/recipe";
import { placedWordLinks, wordLinksAt } from "../../../shared/wordLinks";
import { cleanLine, looksLikeHeading, type ListKind } from "../../../shared/recipeLines";

/**
 * What each typed line of the Ingredients or Directions box looks like (U28, owner's choices
 * 2026-11-29): a heading, a blank line, the times in a step, and the parts Fennl can't read.
 * Pure, so the editor (listEditor/extensions.ts) only draws what this works out.
 */

/**
 * What a box holds: one of the two lists, or Notes (U28, owner's choices 2026-11-29: the same box;
 * since part 2, the move, with bold headings (a line ending in ":", shared/noteLines.ts) and links,
 * but no step numbers, no "?" and no times marked: Fennl doesn't read notes as amounts or times).
 */
export type EditorKind = ListKind | "notes";

export interface LineInfo {
  /** Nothing but spaces. */
  blank: boolean;
  /** Reads as a heading by itself ("For the crust:"), unless the Heading button decided. */
  heading: boolean;
  /** Times in a step (Directions only), where they're written: `[start, end)`. */
  times: readonly (readonly [number, number])[];
  /** The parts Fennl can't read (shared/readingGaps.ts), the only source of a "?". */
  gaps: readonly ReadingGap[];
}

const BLANK: LineInfo = { blank: true, heading: false, times: [], gaps: [] };

const WORDS: LineInfo = { blank: false, heading: false, times: [], gaps: [] };

const NOTE_HEADING: LineInfo = { blank: false, heading: true, times: [], gaps: [] };

/** One line's look, worked out from its words alone. */
export function lineInfo(text: string, list: EditorKind): LineInfo {
  if (list === "notes") {
    if (!text.trim()) return BLANK;
    return noteHeading(text) ? NOTE_HEADING : WORDS;
  }
  const clean = cleanLine(text, list);
  if (!clean) return BLANK;
  const heading = looksLikeHeading(clean);
  const times =
    list === "directions" ? stepTimes(text).map((t) => [t.start, t.end] as const) : ([] as const);
  const gaps = readingGaps(text, list === "directions" ? "step" : "ingredient");
  return { blank: false, heading, times, gaps };
}

/**
 * Lines' looks, kept by their words, so typing only works out the line that changed (a recipe's
 * lines are read again only when their words change). Holds at most `size` lines.
 */
export class LineCache {
  private readonly lines = new Map<string, LineInfo>();
  constructor(
    readonly list: EditorKind,
    private readonly size = 2000,
  ) {}
  get(text: string): LineInfo {
    let info = this.lines.get(text);
    if (info) return info;
    info = lineInfo(text, this.list);
    if (this.lines.size >= this.size) this.lines.clear();
    this.lines.set(text, info);
    return info;
  }
}

/**
 * Directions' step numbers, one per line: null for blank lines and headings. Numbers carry on
 * after blank lines and headings, as on the recipe page.
 */
export function stepNumbers(
  lines: readonly { blank: boolean; heading: boolean }[],
): (number | null)[] {
  let n = 0;
  return lines.map((line) => (line.blank || line.heading ? null : ++n));
}

/**
 * Whether a line's words are all linked (spaces and punctuation aside), from where its links are,
 * `[from, to)` in it: a line that's only a link has no step number (U49, owner's request
 * 2026-12-07).
 */
export function onlyLinked(text: string, ranges: readonly (readonly [number, number])[]): boolean {
  if (ranges.length === 0) return false;
  let rest = "";
  let at = 0;
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (from > at) rest += text.slice(at, from);
    at = Math.max(at, to);
  }
  rest += text.slice(at);
  return !/[\p{L}\p{N}]/u.test(rest);
}

/** The number the next step would take after line `index` (an empty line's faint number). */
export function nextNumber(numbers: readonly (number | null)[], index: number): number {
  for (let i = index; i >= 0; i--) {
    const n = numbers[i];
    if (typeof n === "number") return n + 1;
  }
  return 1;
}

/**
 * Whether a time is finished, so it gets its tint: always on another line; on the line being
 * typed, once the cursor (`cursor`, in the line) has left the time's last word ("18 minu" isn't
 * tinted while it's being typed).
 */
export function timeFinished(
  text: string,
  time: readonly [number, number],
  cursor: number | null,
): boolean {
  if (cursor === null) return true;
  const lastWord = text.lastIndexOf(" ", time[1] - 1) + 1;
  return cursor < Math.max(time[0], lastWord) || cursor > time[1];
}

/** Several blank lines in a row become one (a paste, owner's choice 2026-11-29). */
export function condenseBlankLines(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n");
}

/**
 * The typed lines whose heading the caller decided, from the caller's lines (blank lines
 * skipped): the Heading button's choices, and headings kept from elsewhere (an import's "Crust")
 * that the words alone wouldn't make one, so the box shows what the recipe page shows.
 */
export function headingChoices(
  text: string,
  list: ListKind,
  lines: readonly { heading: boolean; headingByHand?: boolean }[],
): Map<number, boolean> {
  const out = new Map<number, boolean>();
  let kept = -1;
  text.split("\n").forEach((raw, typed) => {
    const clean = cleanLine(raw, list);
    if (!clean) return;
    kept += 1;
    const line = lines[kept];
    if (!line) return;
    if (line.headingByHand || line.heading !== looksLikeHeading(clean)) {
      out.set(typed, line.heading);
    }
  });
  return out;
}

/** The smallest change from `old` to `text`: one replace. */
export function minimalChange(old: string, text: string) {
  let a = 0;
  while (a < old.length && a < text.length && old[a] === text[a]) a++;
  let b = 0;
  while (
    b < old.length - a &&
    b < text.length - a &&
    old[old.length - 1 - b] === text[text.length - 1 - b]
  ) {
    b++;
  }
  return { from: a, to: old.length - b, insert: text.slice(a, text.length - b) };
}

/**
 * The change that shows the caller's `text` in a box now holding `old` (Undo, Redo, Start
 * again), or null when it already does. Line endings are made "\n" first, as the box keeps them.
 */
export function callerChange(old: string, text: string) {
  const want = text.replace(/\r\n?/g, "\n");
  return old === want ? null : minimalChange(old, want);
}

/**
 * The typed lines (from 0) linked to a recipe, from the caller's lines (blank lines skipped, as
 * `headingChoices`): the link marks in the margin.
 */
export function lineLinks(
  text: string,
  list: ListKind,
  lines: readonly { linkedRecipeId?: string | null; heading?: boolean }[],
): { line: number; recipeId: string }[] {
  const out: { line: number; recipeId: string }[] = [];
  let kept = -1;
  text.split("\n").forEach((raw, typed) => {
    if (!cleanLine(raw, list)) return;
    kept += 1;
    // A heading never links to a recipe.
    const id = lines[kept]?.heading ? undefined : lines[kept]?.linkedRecipeId;
    if (id) out.push({ line: typed, recipeId: id });
  });
  return out;
}

/** The index in the caller's lines (blank lines skipped) of typed line `typed`, or -1. */
export function keptIndex(text: string, list: ListKind, typed: number): number {
  const raw = text.split("\n");
  if (!cleanLine(raw[typed] ?? "", list)) return -1;
  return raw.slice(0, typed).filter((t) => cleanLine(t, list)).length;
}

/** A note's typed lines (from 0) linked to a recipe, for the box's margin (U28 part 2). */
export function noteLinkRows(
  text: string,
  links: readonly NoteLink[] | null | undefined,
): { line: number; recipeId: string }[] {
  const out: { line: number; recipeId: string }[] = [];
  noteLines(text, links).forEach((line, i) => {
    if (line.linkedRecipeId) out.push({ line: i, recipeId: line.linkedRecipeId });
  });
  return out;
}

/** Linked words in the box (U49): on typed line `line` (from 0), `[from, to)` in its words. */
export interface WordSpan {
  line: number;
  from: number;
  to: number;
  recipeId: string;
}

/** Where a typed line's kept words start in it (a bullet or step number typed before them). */
function wordsStart(raw: string, list: ListKind): { clean: string; at: number } {
  const clean = cleanLine(raw, list);
  return { clean, at: clean ? raw.indexOf(clean) : 0 };
}

/**
 * The linked words of a list's lines, where they are in the box (U49), from the caller's lines
 * (blank lines skipped, as `headingChoices`). Never on a heading.
 */
export function wordLinkSpans(
  text: string,
  list: ListKind,
  lines: readonly { text: string; heading?: boolean; links?: readonly WordLink[] }[],
): WordSpan[] {
  const out: WordSpan[] = [];
  let kept = -1;
  text.split("\n").forEach((raw, typed) => {
    const { clean, at } = wordsStart(raw, list);
    if (!clean) return;
    kept += 1;
    const line = lines[kept];
    if (!line || line.heading || !line.links) return;
    for (const p of placedWordLinks(clean, line.links)) {
      out.push({ line: typed, from: at + p.range[0], to: at + p.range[1], recipeId: p.recipeId });
    }
  });
  return out;
}

/**
 * A list's lines with their linked words as the box has them (U49): every line's `links` from the
 * spans on its typed line (blank lines skipped); none on a heading.
 */
export function withWordSpans<L extends { text: string; heading: boolean; links?: WordLink[] }>(
  lines: readonly L[],
  text: string,
  list: ListKind,
  spans: readonly WordSpan[],
): L[] {
  const byLine = new Map<number, WordSpan[]>();
  for (const span of spans) byLine.set(span.line, [...(byLine.get(span.line) ?? []), span]);
  const out = [...lines];
  let kept = -1;
  text.split("\n").forEach((raw, typed) => {
    const { clean, at } = wordsStart(raw, list);
    if (!clean) return;
    kept += 1;
    const line = out[kept];
    if (!line) return;
    const here = line.heading ? [] : (byLine.get(typed) ?? []);
    const links = wordLinksAt(
      line.text,
      here.map((s) => ({ from: s.from - at, to: s.to - at, recipeId: s.recipeId })),
    );
    if (sameLinks(line.links, links)) return;
    const copy = { ...line };
    if (links) copy.links = links;
    else delete copy.links;
    out[kept] = copy;
  });
  return out;
}

const sameLinks = (a: readonly WordLink[] | undefined, b: readonly WordLink[] | undefined) =>
  JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** A note's linked words, where they are in the box (U49). */
export function noteWordLinkSpans(
  text: string,
  links: readonly NoteLink[] | null | undefined,
): WordSpan[] {
  const out: WordSpan[] = [];
  noteLines(text, links).forEach((line, i) => {
    for (const p of placedWordLinks(line.text, line.links)) {
      out.push({ line: i, from: p.range[0], to: p.range[1], recipeId: p.recipeId });
    }
  });
  return out;
}
