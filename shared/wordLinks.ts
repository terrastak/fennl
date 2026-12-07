import type { WordLink } from "./recipe";

// Words linked to a recipe (U49, owner's choices 2026-12-07): "Serve with warm tortillas and
// cheese." with "warm tortillas" linked to Homemade Corn Tortillas. A line can hold several. Like a
// note's links, a link is kept beside the words, matched by them (the n-th time they appear in the
// line), so the words stay the master copy and an edit that leaves the linked words alone keeps
// the link. Links made before U49 cover a whole line (`linkedRecipeId`) and stay as they are.

/** The most links one line holds (a sanity cap). */
export const MAX_WORD_LINKS = 20;

/** Where the linked words are in a line: `[start, end)`. */
export type Range = readonly [number, number];

/** Where words appear in a text, each time, left to right, never overlapping. */
function places(text: string, words: string): number[] {
  const out: number[] = [];
  if (!words) return out;
  for (let at = text.indexOf(words); at !== -1; at = text.indexOf(words, at + words.length)) {
    out.push(at);
  }
  return out;
}

/** Where a link's words are in its line, or null when they aren't there (that many times). */
export function wordLinkRange(text: string, link: WordLink): Range | null {
  const start = places(text, link.words)[link.n ?? 0];
  return start === undefined ? null : [start, start + link.words.length];
}

/** A line's links with where they are, left to right; links that overlap an earlier one left out. */
export function placedWordLinks(
  text: string,
  links: readonly WordLink[] | null | undefined,
): { range: Range; recipeId: string }[] {
  if (!links || links.length === 0) return [];
  const placed = links
    .map((link) => ({ range: wordLinkRange(text, link), recipeId: link.recipeId }))
    .filter((p): p is { range: Range; recipeId: string } => p.range !== null)
    .sort((a, b) => a.range[0] - b.range[0]);
  const out: typeof placed = [];
  for (const p of placed) {
    const last = out[out.length - 1];
    if (!last || p.range[0] >= last.range[1]) out.push(p);
  }
  return out;
}

/**
 * A line's links from where they are in it (the editor's linked words), or undefined for none.
 * Spaces at either end of a link's words are left out of it; empty ones are dropped.
 */
export function wordLinksAt(
  text: string,
  spans: readonly { from: number; to: number; recipeId: string }[],
): WordLink[] | undefined {
  const out: WordLink[] = [];
  const sorted = [...spans].sort((a, b) => a.from - b.from);
  let end = 0;
  for (const span of sorted) {
    let from = Math.max(0, span.from, end);
    let to = Math.min(text.length, span.to);
    while (from < to && /\s/.test(text[from] ?? "")) from++;
    while (to > from && /\s/.test(text[to - 1] ?? "")) to--;
    if (to <= from) continue;
    const words = text.slice(from, to);
    // Words overlapping an earlier time they appear ("aa" in "aaa") can't be told apart: left out.
    const n = places(text, words).indexOf(from);
    if (n === -1) continue;
    const link: WordLink =
      n === 0 ? { words, recipeId: span.recipeId } : { words, recipeId: span.recipeId, n };
    out.push(link);
    end = to;
    if (out.length === MAX_WORD_LINKS) break;
  }
  return out.length > 0 ? out : undefined;
}

/**
 * A line's links after its words changed from `before` to `after` (an app's edit that knows only
 * the words, or an import's review): each link whose words are still there the same number of
 * times stays. Undefined when none does.
 */
export function carryWordLinks(
  before: string,
  links: readonly WordLink[] | null | undefined,
  after: string,
): WordLink[] | undefined {
  if (!links || links.length === 0) return undefined;
  if (before === after) return [...links];
  const kept = links.filter((link) => wordLinkRange(after, link) !== null);
  return kept.length > 0 ? kept : undefined;
}

/** The recipes a line links to, in order, each once: its whole-line link, then its words'. */
export function lineLinkIds(line: {
  heading?: boolean;
  linkedRecipeId?: string | null;
  links?: readonly WordLink[] | null;
  text?: string;
}): string[] {
  if (line.heading) return [];
  const ids: string[] = [];
  if (line.linkedRecipeId) ids.push(line.linkedRecipeId);
  const words =
    line.text === undefined
      ? (line.links ?? [])
      : placedWordLinks(line.text, line.links).map((p) => ({ recipeId: p.recipeId }));
  for (const link of words) if (!ids.includes(link.recipeId)) ids.push(link.recipeId);
  return ids;
}

/** Whether a value is a line's links: absent, or up to MAX_WORD_LINKS of words and a recipe. */
export function isWordLinks(
  value: unknown,
  isId: (v: unknown) => boolean,
  maxWords: number,
): value is WordLink[] | undefined {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length > MAX_WORD_LINKS) return false;
  return value.every((link: unknown) => {
    if (typeof link !== "object" || link === null || Array.isArray(link)) return false;
    const l = link as Record<string, unknown>;
    if (!Object.keys(l).every((key) => key === "words" || key === "recipeId" || key === "n")) {
      return false;
    }
    if (typeof l.words !== "string" || !l.words.trim() || l.words.length > maxWords) return false;
    if (!isId(l.recipeId)) return false;
    return (
      l.n === undefined ||
      (Number.isInteger(l.n) && (l.n as number) >= 1 && (l.n as number) <= maxWords)
    );
  });
}
