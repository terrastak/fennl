import { stepTimes } from "../../../shared/cook";
import { readingGaps, type ReadingGap } from "../../../shared/readingGaps";
import { cleanLine, looksLikeHeading, type ListKind } from "../../../shared/recipeLines";

/**
 * What each typed line of the Ingredients or Directions box looks like (U28, owner's choices
 * 2026-11-29): a heading, a blank line, the times in a step, and the parts Fennl can't read.
 * Pure, so the editor (listEditor/extensions.ts) only draws what this works out.
 */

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

/** One line's look, worked out from its words alone. */
export function lineInfo(text: string, list: ListKind): LineInfo {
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
    readonly list: ListKind,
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
 * after a gap and a heading, as on the recipe page.
 */
export function stepNumbers(
  lines: readonly { blank: boolean; heading: boolean }[],
): (number | null)[] {
  let n = 0;
  return lines.map((line) => (line.blank || line.heading ? null : ++n));
}

/** The number the next step would take after line `index` (an empty line's faint number). */
export function nextNumber(numbers: readonly (number | null)[], index: number): number {
  for (let i = index; i >= 0; i--) {
    const n = numbers[i];
    if (typeof n === "number") return n + 1;
  }
  return 1;
}

/** Runs of blank lines, by line index (first and last, inclusive). */
export function blankRuns(blank: readonly boolean[]): { first: number; last: number }[] {
  const runs: { first: number; last: number }[] = [];
  blank.forEach((b, i) => {
    if (!b) return;
    const run = runs.at(-1);
    if (run && run.last === i - 1) run.last = i;
    else runs.push({ first: i, last: i });
  });
  return runs;
}

/**
 * The run of blank lines holding line `line` (from 0) of `count` lines, or null when that line
 * has words: the run that opens to full height while the cursor is on it.
 */
export function runAt(
  line: number,
  count: number,
  blank: (index: number) => boolean,
): { first: number; last: number } | null {
  if (line < 0 || line >= count || !blank(line)) return null;
  let first = line;
  while (first > 0 && blank(first - 1)) first--;
  let last = line;
  while (last < count - 1 && blank(last + 1)) last++;
  return { first, last };
}

/**
 * The runs of blank lines shown as one half-line gap each (owner's choice 2026-11-29): every
 * run, except the lines of the open one (`open`, line indices, inclusive), which show at full
 * height. A run only partly open (while a word is still being composed) keeps the rest folded.
 */
export function foldedRuns(
  blank: readonly boolean[],
  open: { first: number; last: number } | null,
): { first: number; last: number }[] {
  const out: { first: number; last: number }[] = [];
  for (const run of blankRuns(blank)) {
    if (!open || open.last < run.first || open.first > run.last) {
      out.push(run);
      continue;
    }
    if (open.first > run.first) out.push({ first: run.first, last: open.first - 1 });
    if (open.last < run.last) out.push({ first: open.last + 1, last: run.last });
  }
  return out;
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
