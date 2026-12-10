import type { DirectionStep, IngredientLine } from "./recipe";
import { cleanLine, directionsFromText, ingredientsFromText, type ListKind } from "./recipeLines";

// What Mela's and Crouton's readers share (U57, shared/mela.ts and shared/crouton.ts): their
// lists come with headings already marked, their text has a little Markdown, their photos are
// base64 with no id of their own, and they keep no hash of the recipe, so Fennl makes its own
// fingerprints to know when a recipe changed in the app or a photo was brought in before.

/** One line of a list as the app gives it, with whether the app marks it as a heading. */
export interface AppLine {
  text: string;
  heading: boolean;
}

/**
 * The lines as Fennl's own list lines: each line read as typed text is, then the app's own
 * headings kept as headings (and a line the app doesn't call a heading left as Fennl reads it).
 */
export function appLines(lines: AppLine[], kind: "ingredients"): IngredientLine[];
export function appLines(lines: AppLine[], kind: "directions"): DirectionStep[];
export function appLines(lines: AppLine[], kind: ListKind): IngredientLine[] | DirectionStep[] {
  const kept = lines
    .map((line) => ({ text: line.text.replace(/\s*\n+\s*/g, " "), heading: line.heading }))
    .filter((line) => cleanLine(line.text, kind) !== "");
  const text = kept.map((line) => line.text).join("\n");
  const read = kind === "ingredients" ? ingredientsFromText(text) : directionsFromText(text);
  return read.map((line, i) => (kept[i]?.heading ? { ...line, heading: true } : line));
}

/**
 * Markdown as plain words: a link keeps its words ("[the sauce](mela://…)" is "the sauce"),
 * bold and italic marks go. Headings ("# …") and bullets are left for the caller and the list
 * reader.
 */
export function markdownWords(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, "$1")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(^|[\s(])\*(?=\S)([^*\n]*?\S)\*(?=[\s).,;:!?]|$)/gm, "$1$2")
    .replace(/(^|[\s(])_(?=\S)([^_\n]*?\S)_(?=[\s).,;:!?]|$)/gm, "$1$2");
}

/** A "# Heading" line of Markdown: its words, or null when the line isn't one. */
export function markdownHeading(line: string): string | null {
  const match = /^\s*#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
  return match?.[1] ? match[1] : null;
}

/**
 * Notes with Markdown, as Fennl's notes: words kept, a "# Heading" line written as a heading the
 * way Fennl's notes have them (a line ending in ":", shared/noteLines.ts).
 */
export function markdownNotes(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const heading = markdownHeading(line);
      if (heading === null) return markdownWords(line);
      const words = markdownWords(heading);
      return /[:.!?]$/.test(words) ? words : `${words}:`;
    })
    .join("\n");
}

/**
 * A short fingerprint of some text (two 32-bit FNV-1a hashes, as 16 hex digits): the same text
 * always gives the same one. Not for security: only to tell whether a recipe or photo changed.
 */
export function fingerprint(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
    b ^= b >>> 15;
  }
  return a.toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

/** What kind of picture base64 data holds, from its first bytes: a file ending for its name. */
export function pictureEnding(data: string): string {
  if (data.startsWith("/9j/")) return "jpg";
  if (data.startsWith("iVBOR")) return "png";
  if (data.startsWith("R0lGOD")) return "gif";
  if (data.startsWith("UklGR")) return "webp";
  return "jpg";
}

/** Base64 data with the spaces and line breaks some exports add taken out. */
export const base64Data = (data: string) => data.replace(/\s+/g, "");
