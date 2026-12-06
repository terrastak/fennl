// The recipe list's A to Z order and the letter each recipe is filed under (U43, owner's
// choices 2026-12-05). Accents and capitals don't count ("Éclairs" among the E's), quotes and
// punctuation at the start are skipped ("“Best” Brownies" under B, "'Nduja Pasta" under N), and
// titles that start with a number or a letter outside A to Z (another alphabet) come last, under
// "#", as the phone's Contacts does. "The" and "A" are kept as written ("The Best Brownies" is
// under T, as in Paprika). The list's letters (A to Z down its side) use the same rule, so they
// always match the order.

/** Letters with no accent to take off that still belong to a plain letter. */
const PLAIN: Record<string, string> = {
  Æ: "A",
  Ø: "O",
  Œ: "O",
  ß: "S",
  Ð: "D",
  Þ: "T",
  Ł: "L",
  Đ: "D",
  Ħ: "H",
  Ŧ: "T",
  Ŋ: "N",
  Ĳ: "I",
};

/** The title without the quotes, punctuation and spaces at its start. */
function trimmedStart(title: string): string {
  return title.replace(/^[\s\p{P}\p{S}]+/u, "");
}

/**
 * The letter a title is filed under: "A" to "Z", or "#" for one starting with a number, a letter
 * outside A to Z, or nothing at all.
 */
export function titleLetter(title: string): string {
  const first = [...trimmedStart(title)][0];
  if (!first) return "#";
  const upper = first.toLocaleUpperCase("en");
  const plain = PLAIN[upper] ?? upper.normalize("NFD").replace(/\p{M}+/gu, "");
  return /^[A-Z]$/.test(plain) ? plain : "#";
}

/** The letters down the list's side, in order. */
export const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];

// Accents and capitals don't count; numbers inside titles in number order ("2 eggs" before "10").
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/** The list's A to Z order: by letter (with "#" last), then by the title from its first letter. */
export function compareTitles(a: string, b: string): number {
  const la = titleLetter(a);
  const lb = titleLetter(b);
  if (la !== lb) return LETTERS.indexOf(la) - LETTERS.indexOf(lb);
  return collator.compare(trimmedStart(a), trimmedStart(b)) || collator.compare(a, b);
}
