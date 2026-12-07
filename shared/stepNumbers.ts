import type { DirectionStep, WordLink } from "./recipe";
import { placedWordLinks } from "./wordLinks";

// Directions' step numbers (U27; U49, owner's request 2026-12-07): every step is numbered,
// carrying on across headings, except a heading and a line that is only a link to a recipe ("Also
// recommended:" then "Southern Caramel Cake", linked): that's not a step to do. The editor, the
// recipe page, printing and the export all number this way.

/** Whether a line's words are all linked words (spaces and punctuation aside). */
export function isLinkOnly(line: {
  text: string;
  heading?: boolean;
  links?: readonly WordLink[] | null;
}): boolean {
  if (line.heading || !line.links || line.links.length === 0) return false;
  let rest = "";
  let at = 0;
  for (const { range } of placedWordLinks(line.text, line.links)) {
    rest += line.text.slice(at, range[0]);
    at = range[1];
  }
  if (at === 0) return false;
  rest += line.text.slice(at);
  return !/[\p{L}\p{N}]/u.test(rest);
}

/** Each step's number by its id; headings and lines that are only a link have none. */
export function stepNumbersOf(
  steps: readonly Pick<DirectionStep, "id" | "text" | "heading" | "links">[],
): Map<string, number> {
  const out = new Map<string, number>();
  let n = 0;
  for (const step of steps) if (!step.heading && !isLinkOnly(step)) out.set(step.id, ++n);
  return out;
}
