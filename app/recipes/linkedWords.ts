import type { StepTime } from "../../shared/cook";
import type { WordLink } from "../../shared/recipe";
import type { Piece, ShownLine } from "../../shared/scale";
import { placedWordLinks } from "../../shared/wordLinks";

// A line's linked words on the recipe page (U49, owner's choices 2026-12-07): only the words
// linked are the link. The page shows a line scaled or converted, so the words are found again in
// what's shown, the same time they appear in what's written (scaling only changes amounts and
// units, never the words around them); a link whose words can't be found that way (its words
// include an amount Fennl changed, or a time) is left `missing`, for the page to name after the
// line instead.

/** A part of a shown line: words (`recipeId` when they're linked), or a time in a step. */
export type LinePart = { line: ShownLine; recipeId?: string } | { time: StepTime };

const shownText = (line: ShownLine) => line.pieces.map((p) => p.text).join("");

/** The same, with an amount Fennl added to a step (U70) blanked out: never the step's own words. */
const writtenText = (line: ShownLine) =>
  line.pieces.map((p) => (p.added ? "\0".repeat(p.text.length) : p.text)).join("");

/** Where words appear in a text, left to right, never overlapping. */
function places(text: string, words: string): number[] {
  const out: number[] = [];
  for (let at = text.indexOf(words); at !== -1; at = text.indexOf(words, at + words.length)) {
    out.push(at);
  }
  return out;
}

/** The pieces of a shown line between `from` and `to` (in its shown text). */
function slice(line: ShownLine, from: number, to: number): ShownLine {
  const pieces: Piece[] = [];
  let at = 0;
  for (const piece of line.pieces) {
    const end = at + piece.text.length;
    const a = Math.max(from, at);
    const b = Math.min(to, end);
    if (b > a) pieces.push({ ...piece, text: piece.text.slice(a - at, b - at) });
    at = end;
  }
  return { pieces, changed: pieces.some((p) => p.changed) };
}

/**
 * A line's parts with its linked words marked. `text` is the line as written; `parts` how it's
 * shown (its words, and a step's times); `timeText` what a time shows.
 */
export function withWordLinks(
  text: string,
  parts: readonly LinePart[],
  links: readonly WordLink[] | null | undefined,
): { parts: LinePart[]; missing: string[] } {
  const placed = placedWordLinks(text, links);
  if (placed.length === 0) return { parts: [...parts], missing: [] };

  // The shown text, parts end to end (a time as its own words, which are never changed).
  const starts: number[] = [];
  let shown = "";
  for (const part of parts) {
    starts.push(shown.length);
    shown += "time" in part ? text.slice(part.time.start, part.time.end) : writtenText(part.line);
  }

  // Each link where it is in the shown text, unless it runs into a time.
  const found: { from: number; to: number; recipeId: string }[] = [];
  const missing: string[] = [];
  for (const { range, recipeId } of placed) {
    const words = text.slice(range[0], range[1]);
    const nth = places(text.slice(0, range[0]), words).length;
    const from = places(shown, words)[nth];
    const to = from === undefined ? undefined : from + words.length;
    const inTime =
      from !== undefined &&
      parts.some((part, i) => {
        if (!("time" in part)) return false;
        const start = starts[i] ?? 0;
        const end = start + (part.time.end - part.time.start);
        return from < end && (to ?? from) > start;
      });
    if (from === undefined || to === undefined || inTime) {
      if (!missing.includes(recipeId)) missing.push(recipeId);
    } else found.push({ from, to, recipeId });
  }
  if (found.length === 0) return { parts: [...parts], missing };

  // The words parts cut where links start and end.
  const out: LinePart[] = [];
  parts.forEach((part, i) => {
    if ("time" in part) {
      out.push(part);
      return;
    }
    const start = starts[i] ?? 0;
    const length = shownText(part.line).length;
    let at = 0;
    for (const link of found) {
      const a = Math.max(0, link.from - start);
      const b = Math.min(length, link.to - start);
      if (b <= a) continue;
      if (a > at) out.push({ line: slice(part.line, at, a) });
      out.push({ line: slice(part.line, a, b), recipeId: link.recipeId });
      at = b;
    }
    if (at < length || length === 0)
      out.push({ line: at === 0 ? part.line : slice(part.line, at, length) });
  });
  return { parts: out, missing };
}
