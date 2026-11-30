import type { NoteLink } from "./recipe";
import { pairUp } from "./recipeLines";

// Notes with headings and links (U28, owner's choices 2026-11-29). A note stays plain text, as
// typed: its words are the master copy, so search, importers and the text limits read it as
// always. What a note adds:
//
// - Headings: a line ending in a colon ("Make ahead:") shows bold. It's just the text, so the
//   Heading button adds or takes away the colon.
// - Links: a line can link to one recipe ("Serve with the gravy." → Gravy), kept beside the text as
//   NoteLink entries matched to their line by its words. An app that only knows the text keeps a
//   link while it leaves that line alone (the words still match) or edits it lightly (paired as
//   recipeLines pairs edited lines); a line deleted loses its link.

/** One line of a note, as shown. */
export interface NoteLine {
  /** As typed. */
  text: string;
  /** Shown bold: ends with a colon (noteHeading). */
  heading: boolean;
  /** Nothing but spaces: a paragraph break. */
  blank: boolean;
  /** The recipe it links to, or null. Never on a heading or a blank line. */
  linkedRecipeId: string | null;
}

/** The longest line that reads as a heading, colon included (as in the lists). */
const HEADING_LENGTH = 80;

/**
 * Whether a note's line is a heading: it ends with a colon and is short. Unlike the lists, an
 * amount doesn't stop it ("Day 2:"): a note has no amounts to read, and the Heading button must
 * always work.
 */
export function noteHeading(line: string): boolean {
  const text = line.trim();
  return text.length > 1 && text.endsWith(":") && text.length <= HEADING_LENGTH;
}

/** A line's words, as a link matches them. */
const words = (line: NoteLine) => line.text.trim();

/** A line a link can be on: words that aren't a heading. */
const linkable = (line: NoteLine) => !line.blank && !line.heading;

/** A note's lines with their links attached. Every typed line is one, blank lines included. */
export function noteLines(text: string, links: readonly NoteLink[] | null | undefined): NoteLine[] {
  const lines: NoteLine[] = text.split(/\r?\n/).map((raw) => {
    const blank = raw.trim() === "";
    return { text: raw, heading: !blank && noteHeading(raw), blank, linkedRecipeId: null };
  });
  if (!links || links.length === 0) return lines;

  // First by exact words: the n-th line with these words.
  const unplaced: NoteLink[] = [];
  for (const link of links) {
    let seen = 0;
    const wanted = link.n ?? 0;
    const at = lines.findIndex((line) => {
      if (!linkable(line) || words(line) !== link.text) return false;
      return seen++ === wanted;
    });
    const line = at === -1 ? undefined : lines[at];
    if (line && line.linkedRecipeId === null) line.linkedRecipeId = link.recipeId;
    else if (!line) unplaced.push(link);
  }
  if (unplaced.length === 0) return lines;

  // Then lines edited lightly since (by an app that only knows the text), as the lists pair them.
  const open = lines.filter((line) => linkable(line) && line.linkedRecipeId === null);
  const pairs = pairUp(
    unplaced.map((link) => link.text),
    open.map(words),
  );
  pairs.forEach((i, j) => {
    const link = i === -1 ? undefined : unplaced[i];
    const line = open[j];
    if (link && line) line.linkedRecipeId = link.recipeId;
  });
  return lines;
}

/** The links of lines that carry one, numbered among lines with the same words; null if none. */
export function noteLinksFrom(lines: readonly NoteLine[]): NoteLink[] | null {
  const links: NoteLink[] = [];
  const counts = new Map<string, number>();
  for (const line of lines) {
    if (!linkable(line)) continue;
    const text = words(line);
    const n = counts.get(text) ?? 0;
    counts.set(text, n + 1);
    if (line.linkedRecipeId) {
      links.push(
        n === 0
          ? { text, recipeId: line.linkedRecipeId }
          : { text, recipeId: line.linkedRecipeId, n },
      );
    }
  }
  return links.length > 0 ? links : null;
}

/**
 * A note's links after its text changed from `oldText` to `newText`: each link follows its line
 * (unchanged lines wherever they moved, lightly edited ones in place). A line that's gone, or now a
 * heading, loses its link.
 */
export function carryNoteLinks(
  oldText: string,
  oldLinks: readonly NoteLink[] | null | undefined,
  newText: string,
): NoteLink[] | null {
  if (!oldLinks || oldLinks.length === 0) return null;
  const before = noteLines(oldText, oldLinks).filter((line) => !line.blank);
  const after = noteLines(newText, null);
  const typed = after.filter((line) => !line.blank);
  const pairs = pairUp(before.map(words), typed.map(words));
  pairs.forEach((i, j) => {
    const old = i === -1 ? undefined : before[i];
    const line = typed[j];
    if (old?.linkedRecipeId && line && linkable(line)) line.linkedRecipeId = old.linkedRecipeId;
  });
  return noteLinksFrom(after);
}

/**
 * Links a note's line (its index among every typed line) to a recipe, or unlinks it (null). A blank
 * line or a heading can't be linked: the links come back unchanged.
 */
export function setNoteLink(
  text: string,
  links: readonly NoteLink[] | null | undefined,
  lineIndex: number,
  recipeId: string | null,
): NoteLink[] | null {
  const lines = noteLines(text, links);
  const line = lines[lineIndex];
  if (!line || (recipeId !== null && !linkable(line))) return noteLinksFrom(lines);
  line.linkedRecipeId = recipeId;
  return noteLinksFrom(lines);
}

/**
 * The Heading button on a note's line (its index among every typed line): a heading loses its
 * colon; a line of words gains one, if it's short enough to be a heading. A blank line stays.
 */
export function toggleNoteHeading(text: string, lineIndex: number): string {
  const lines = text.split(/\r?\n/);
  const line = lines[lineIndex];
  if (line === undefined || line.trim() === "") return text;
  if (noteHeading(line)) lines[lineIndex] = line.replace(/\s*:\s*$/, "");
  else {
    const kept = line.replace(/\s+$/, "");
    if (kept.trim().length + 1 > HEADING_LENGTH) return text;
    lines[lineIndex] = `${kept}:`;
  }
  return lines.join("\n");
}

/**
 * A note as saved: several blank lines in a row become one (U28, owner's choice 2026-11-29), and
 * blank lines at the start and end go.
 */
export function condenseBlankLines(text: string): string {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const blank = line.trim() === "";
    if (blank && (out.length === 0 || out[out.length - 1] === "")) continue;
    out.push(blank ? "" : line);
  }
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

/** The recipes a note's lines link to, in order, each once (links matching no line left out). */
export function noteLinkIds(text: string, links: readonly NoteLink[] | null | undefined): string[] {
  if (!links || links.length === 0) return [];
  const ids: string[] = [];
  for (const line of noteLines(text, links)) {
    if (line.linkedRecipeId && !ids.includes(line.linkedRecipeId)) ids.push(line.linkedRecipeId);
  }
  return ids;
}
