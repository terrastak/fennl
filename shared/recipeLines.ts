import type { DirectionStep, IngredientLine } from "./recipe";
import { carryWordLinks } from "./wordLinks";

/**
 * People type or paste ingredients and directions into one text box each; the recipe keeps them
 * as lines with IDs (shared/recipe.ts). This file goes between the two:
 *
 * - textFromLines: the text box, exactly as the lines read.
 * - linesFromText: lines from the text box. Pasted bullets (and, for directions, step numbers)
 *   are cleaned off and blank lines dropped (in the recipe editor, a run of them is kept as one
 *   gap, U28). Headings are recognised ("For the crust:", or an
 *   ALL-CAPS line with no amount), unless the heading button decided.
 *
 * Every line that's recognisably the same as before keeps its ID, its heading choice and its
 * linked recipe: unchanged lines wherever they moved, and lightly edited lines
 * ("1 cup BBQ sauce" → "1½ cups BBQ sauce") in the same place. A changed line loses how the
 * ingredient reader understood it, so it's read again.
 */

export type ListKind = "ingredients" | "directions";

type Line = IngredientLine | DirectionStep;

/** Bullets and checkboxes pasted from websites and documents, followed by a space. */
const BULLET = /^[\s]*(?:[•◦▪▫●○■□▢☐✓✔✗➤►▸‣⁃∙·*]|[-–—](?=\s))\s*/u;

/** "1.", "1)", "Step 1:", "Step 1." at the start of a direction. */
const STEP_NUMBER = /^\s*(?:step\s*\d+\s*[.:)-]?|\d+\s*[.)])\s+/i;

/** Digits and fraction characters: an ingredient amount. */
const AMOUNT = /[0-9¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/u;

/** Cleans one pasted line: surrounding spaces, bullets, and (directions) step numbers. */
export function cleanLine(raw: string, kind: ListKind): string {
  let line = raw.replace(/\s+$/u, "").replace(BULLET, "");
  if (kind === "directions") line = line.replace(STEP_NUMBER, "");
  return line.trim();
}

/**
 * Whether a line reads as a section heading: it ends with a colon and has no amount
 * ("For the crust:", "TO MAKE AVOCADO CREMA:"), or it's short, ALL CAPS, with no amount
 * ("CHICKEN"). A step that starts with a label ("FOR THE GRAVY: Toast the chiles…") isn't one.
 */
export function looksLikeHeading(text: string): boolean {
  if (AMOUNT.test(text)) return false;
  if (colonHeading(text)) return true;
  const letters = text.replace(/[^\p{L}]/gu, "");
  return letters.length >= 2 && text.length <= 60 && letters === letters.toUpperCase();
}

/**
 * The colon rule alone: a line with no amount that ends with a colon, at most 80 characters ("For
 * the crust:"). Notes' headings follow only this rule (U28): a line in capitals stays words.
 */
export function colonHeading(text: string): boolean {
  return !AMOUNT.test(text) && text.endsWith(":") && text.length <= 80;
}

/** Options for going between the text box and lines. */
export interface GapOptions {
  /**
   * Keep where blank lines were typed (U28, the recipe editor): a run of blank lines before a line
   * becomes one gap (`gapBefore`), and the box shows one blank line there. Off: blank lines are
   * dropped and gaps ignored, as importers and every other reader expect.
   */
  gaps?: boolean;
}

/** The text box: one line per line, as written (with gaps on, a blank line before each gap). */
export function textFromLines(lines: readonly Line[], options: GapOptions = {}): string {
  const out: string[] = [];
  lines.forEach((line, i) => {
    if (options.gaps && line.gapBefore && i > 0) out.push("");
    out.push(line.text);
  });
  return out.join("\n");
}

/** How alike two lines are, 0 to 1 (letter pairs in common: the Dice coefficient). */
function similarity(a: string, b: string): number {
  const pairs = (s: string) => {
    const t = s.toLowerCase().replace(/\s+/g, " ");
    const out = new Map<string, number>();
    for (let i = 0; i < t.length - 1; i++) {
      const pair = t.slice(i, i + 2);
      out.set(pair, (out.get(pair) ?? 0) + 1);
    }
    return out;
  };
  const pa = pairs(a);
  const pb = pairs(b);
  let total = 0;
  for (const n of pa.values()) total += n;
  for (const n of pb.values()) total += n;
  if (total === 0) return a.toLowerCase() === b.toLowerCase() ? 1 : 0;
  let shared = 0;
  for (const [pair, n] of pa) shared += Math.min(n, pb.get(pair) ?? 0);
  return (2 * shared) / total;
}

/** How alike an edited line must be to count as the same line, in its place… */
const SAME_LINE = 0.6;
/** …or anywhere in the list (edited and moved at once). */
const SAME_LINE_MOVED = 0.75;

/**
 * Pairs new texts with previous lines: index in `previous` for each new text, or -1. Unchanged
 * texts pair first, in order (longest common sequence), then unchanged texts that moved, then
 * edited lines between the same unchanged neighbours, then closely alike lines anywhere.
 */
export function pairUp(previous: readonly string[], next: readonly string[]): number[] {
  const n = previous.length;
  const m = next.length;
  const pairs = new Array<number>(m).fill(-1);
  const used = new Array<boolean>(n).fill(false);

  // Longest common sequence of identical texts (a table of lengths from each position on).
  const table = new Int32Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => table[i * (m + 1) + j] ?? 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * (m + 1) + j] =
        previous[i] === next[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  for (let i = 0, j = 0; i < n && j < m;) {
    if (previous[i] === next[j]) {
      pairs[j] = i;
      used[i] = true;
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }

  const anchors = pairs.slice();

  // Lines moved elsewhere, unchanged.
  for (let j = 0; j < m; j++) {
    if (pairs[j] !== -1) continue;
    const i = previous.findIndex((text, k) => !used[k] && text === next[j]);
    if (i !== -1) {
      pairs[j] = i;
      used[i] = true;
    }
  }

  const closest = (j: number, from: number, to: number, threshold: number) => {
    let best = -1;
    let bestScore = threshold;
    for (let i = from; i < to; i++) {
      if (used[i]) continue;
      const score = similarity(previous[i] ?? "", next[j] ?? "");
      if (score >= bestScore) {
        best = i;
        bestScore = score;
      }
    }
    if (best !== -1) {
      pairs[j] = best;
      used[best] = true;
    }
  };

  // Edited lines: between the same unchanged neighbours, alike enough; one line changed alone
  // between them only by words added or taken off its end is the same line, however short (its
  // first letters typed, "G" to "Gr").
  for (let j = 0; j < m; j++) {
    if (pairs[j] !== -1) continue;
    let before = -1;
    let newBefore = -1;
    for (let k = j - 1; k >= 0; k--) {
      const anchor = anchors[k] ?? -1;
      if (anchor !== -1) {
        before = anchor;
        newBefore = k;
        break;
      }
    }
    let after = n;
    let newAfter = m;
    for (let k = j + 1; k < m; k++) {
      const anchor = anchors[k] ?? -1;
      if (anchor !== -1) {
        after = anchor;
        newAfter = k;
        break;
      }
    }
    const was = previous[before + 1] ?? "";
    const now = next[j] ?? "";
    const typedOn =
      after - before === 2 &&
      newAfter - newBefore === 2 &&
      was !== "" &&
      (now.startsWith(was) || was.startsWith(now));
    closest(j, before + 1, after, typedOn ? 0 : SAME_LINE);
  }

  // Edited and moved: anywhere, but only when very alike.
  for (let j = 0; j < m; j++) {
    if (pairs[j] === -1) closest(j, 0, n, SAME_LINE_MOVED);
  }
  return pairs;
}

function makeId(): string {
  return crypto.randomUUID();
}

/** A line as worked out from the text box, before what belongs to the old line is carried. */
interface NewLine {
  id: string;
  text: string;
  heading: boolean;
  gapBefore?: true;
}

function rebuild<T extends Line>(
  text: string,
  previous: readonly T[],
  kind: ListKind,
  newId: () => string,
  carry: (old: T | undefined, line: NewLine) => T,
  options: GapOptions,
): T[] {
  const texts: string[] = [];
  const gaps: boolean[] = [];
  let blank = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = cleanLine(raw, kind);
    if (!line) {
      blank = true;
      continue;
    }
    // Blank lines before the first line are dropped; after the last, they're never seen.
    gaps.push(blank && texts.length > 0);
    texts.push(line);
    blank = false;
  }
  const pairs = pairUp(
    previous.map((line) => line.text),
    texts,
  );
  return texts.map((lineText, j) => {
    const paired = pairs[j] ?? -1;
    const old = paired === -1 ? undefined : previous[paired];
    const heading =
      old && (old.headingByHand || old.text === lineText)
        ? old.heading
        : looksLikeHeading(lineText);
    const line: NewLine = { id: old?.id ?? newId(), text: lineText, heading };
    if (options.gaps && gaps[j]) line.gapBefore = true;
    return carry(old, line);
  });
}

/** Ingredient lines from the text box, keeping what belongs to lines that are still there. */
export function ingredientsFromText(
  text: string,
  previous: readonly IngredientLine[] = [],
  newId: () => string = makeId,
  options: GapOptions = {},
): IngredientLine[] {
  return rebuild(
    text,
    previous,
    "ingredients",
    newId,
    (old, line) => {
      const result: IngredientLine = { ...line };
      if (old?.headingByHand) result.headingByHand = true;
      if (old?.linkedRecipeId && !line.heading) result.linkedRecipeId = old.linkedRecipeId;
      const links = line.heading
        ? undefined
        : carryWordLinks(old?.text ?? "", old?.links, line.text);
      if (links) result.links = links;
      if (old?.parsed && old.text === line.text) result.parsed = old.parsed;
      return result;
    },
    options,
  );
}

/** Direction steps from the text box, keeping IDs, heading choices and linked recipes (U27). */
export function directionsFromText(
  text: string,
  previous: readonly DirectionStep[] = [],
  newId: () => string = makeId,
  options: GapOptions = {},
): DirectionStep[] {
  return rebuild(
    text,
    previous,
    "directions",
    newId,
    (old, line) => {
      const result: DirectionStep = { ...line };
      if (old?.headingByHand) result.headingByHand = true;
      if (old?.linkedRecipeId && !line.heading) result.linkedRecipeId = old.linkedRecipeId;
      const links = line.heading
        ? undefined
        : carryWordLinks(old?.text ?? "", old?.links, line.text);
      if (links) result.links = links;
      return result;
    },
    options,
  );
}

/** The heading button: makes a line a heading (or not), regardless of how it reads. */
export function setHeading<T extends Line>(lines: readonly T[], id: string, heading: boolean): T[] {
  return lines.map((line) => (line.id === id ? { ...line, heading, headingByHand: true } : line));
}
