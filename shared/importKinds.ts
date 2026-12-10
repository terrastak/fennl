// One place to import (U55, owner's choices 2026-12-08): whatever is dropped on Fennl, chosen or
// pasted, Fennl works out what each file is from its name and its first bytes, with no AI and no
// upload, and hands it to the importer for that kind. A new kind of file (another recipe app's
// export, say) is one more entry in `RECOGNISERS` and one more reader, nothing else.

/** What a file is, as far as importing goes. */
export type ImportKind =
  /** A Paprika library (.paprikarecipes). */
  | "paprika"
  /** A Mela library (.melarecipes) or one Mela recipe (.melarecipe). */
  | "mela"
  /** A Crouton export: a .zip of .crumb files, or one .crumb. */
  | "crouton"
  /** A PDF, read page by page on the device. */
  | "pdf"
  /** Word (.docx, and older .doc), LibreOffice, Rich Text, text or Markdown: its text taken out on the device. */
  | "document"
  /** A web page saved from a browser (.html; Safari's .webarchive, Chrome's and Edge's .mhtml). */
  | "webpage"
  /** A photo or a screenshot. */
  | "photo"
  /** A link file (.url, .webloc, .desktop): only a page's address (U55 part 3). */
  | "link"
  /** Google Drive for desktop's .gdoc shortcut: only a Google Doc's id (U55 part 4). */
  | "gdoc"
  /** Something Fennl can't read (yet). */
  | "unreadable";

/**
 * Why a file can't be read, when Fennl can say how to save it as something it can. ("doc" and
 * "odt" were before U55 part 3, which reads them; kept for files already shared as those.)
 */
export type UnreadableReason = "doc" | "pages" | "odt" | "empty" | "unknown";

export interface Recognised {
  kind: ImportKind;
  /** For `unreadable` only. */
  reason?: UnreadableReason;
}

/** What a recogniser looks at: the file's name, the type the browser gives it, its first bytes. */
export interface FileFacts {
  name: string;
  /** The browser's own guess ("image/png"), often empty. */
  type: string;
  size: number;
  /** The file's first bytes (at least the first 32, when it has them). */
  head: Uint8Array;
}

/**
 * How many of a file's first bytes to read before recognising it: enough for a zip's first few
 * entries' names, so a Crouton export (a plain .zip) is told from a zip of something else.
 */
export const HEAD_BYTES = 1024;

/** The file's ending, in small letters, without the dot ("" when it has none). */
export function extensionOf(name: string): string {
  return /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
}

const startsWith = (head: Uint8Array, bytes: number[], at = 0) =>
  head.length >= at + bytes.length && bytes.every((b, i) => head[at + i] === b);
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
/** The head as text, a byte-order mark and leading spaces left out, in small letters. */
const headText = (head: Uint8Array) =>
  String.fromCharCode(...head.subarray(startsWith(head, [0xef, 0xbb, 0xbf]) ? 3 : 0))
    .trimStart()
    .toLowerCase();

/**
 * A zip whose first entries' names end in `.${ending}` ("crumb"). Each entry's name is stored
 * uncompressed in its header, so a folder's entry and a recipe or two fit in the first bytes.
 */
function zipHolds(head: Uint8Array, ending: string): boolean {
  const u16 = (at: number) => (head[at] ?? 0) | ((head[at + 1] ?? 0) << 8);
  const u32 = (at: number) => (u16(at) | (u16(at + 2) << 16)) >>> 0;
  let at = 0;
  for (let entry = 0; entry < 8 && at + 30 <= head.length; entry++) {
    if (!startsWith(head, [0x50, 0x4b, 0x03, 0x04], at)) return false;
    const nameLength = u16(at + 26);
    const name = String.fromCharCode(...head.subarray(at + 30, at + 30 + nameLength));
    if (name.toLowerCase().endsWith(`.${ending}`)) return true;
    const size = u32(at + 18);
    // A size given only after the data (bit 3) can't be skipped: no further entries to look at.
    if (u16(at + 6) & 0x08 && size === 0 && !name.endsWith("/")) return false;
    at += 30 + nameLength + u16(at + 28) + size;
  }
  return false;
}

const isPdf = (head: Uint8Array) => startsWith(head, ascii("%PDF"));
const isRtf = (head: Uint8Array) => startsWith(head, ascii("{\\rtf"));
const isHtml = (head: Uint8Array) => /^<(!doctype html|html|head|meta)\b/.test(headText(head));
function isPicture(head: Uint8Array): boolean {
  return (
    startsWith(head, [0xff, 0xd8, 0xff]) || // JPEG
    startsWith(head, [0x89, 0x50, 0x4e, 0x47]) || // PNG
    startsWith(head, ascii("GIF8")) ||
    (startsWith(head, ascii("RIFF")) && startsWith(head, ascii("WEBP"), 8)) ||
    // HEIC and HEIF photos from iPhones, and AVIF: "ftyp" then the brand.
    (startsWith(head, ascii("ftyp"), 4) &&
      ["heic", "heix", "hevc", "mif1", "msf1", "avif"].some((brand) =>
        startsWith(head, ascii(brand), 8),
      ))
  );
}

const PICTURE_ENDINGS = new Set(["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif"]);
const DOCUMENT_ENDINGS = new Set(["docx", "doc", "odt", "rtf", "txt", "text", "md", "markdown"]);
const SAVED_PAGE_ENDINGS = new Set(["html", "htm", "webarchive", "mhtml", "mht"]);
const LINK_ENDINGS = new Set(["url", "webloc", "desktop"]);

/** A photo by its name or the browser's type alone, for deciding before the file is read. */
export function looksLikePhoto(name: string, type: string): boolean {
  return type.startsWith("image/") || PICTURE_ENDINGS.has(extensionOf(name));
}

interface Recogniser {
  kind: ImportKind;
  reason?: UnreadableReason;
  test(file: FileFacts, ending: string): boolean;
}

/**
 * In order: the first that says yes wins. By the file's ending first where it's certain, then by
 * its bytes for files with no ending or the wrong one.
 */
const RECOGNISERS: readonly Recogniser[] = [
  { kind: "unreadable", reason: "empty", test: (file) => file.size === 0 },
  { kind: "paprika", test: (_file, ending) => ending === "paprikarecipes" },
  { kind: "mela", test: (_file, ending) => ending === "melarecipes" || ending === "melarecipe" },
  { kind: "crouton", test: (_file, ending) => ending === "crumb" },
  { kind: "crouton", test: (file) => zipHolds(file.head, "crumb") },
  { kind: "mela", test: (file) => zipHolds(file.head, "melarecipe") },
  { kind: "paprika", test: (file) => zipHolds(file.head, "paprikarecipe") },
  { kind: "pdf", test: (file, ending) => ending === "pdf" || isPdf(file.head) },
  { kind: "unreadable", reason: "pages", test: (_file, ending) => ending === "pages" },
  { kind: "webpage", test: (_file, ending) => SAVED_PAGE_ENDINGS.has(ending) },
  { kind: "link", test: (_file, ending) => LINK_ENDINGS.has(ending) },
  { kind: "gdoc", test: (_file, ending) => ending === "gdoc" },
  {
    kind: "photo",
    test: (file, ending) =>
      PICTURE_ENDINGS.has(ending) || file.type.startsWith("image/") || isPicture(file.head),
  },
  { kind: "document", test: (file, ending) => DOCUMENT_ENDINGS.has(ending) || isRtf(file.head) },
  { kind: "webpage", test: (file) => file.type === "text/html" || isHtml(file.head) },
  { kind: "document", test: (file) => file.type === "text/plain" || file.type === "text/markdown" },
];

/** What a file is. */
export function recogniseFile(file: FileFacts): Recognised {
  const ending = extensionOf(file.name);
  for (const recogniser of RECOGNISERS) {
    if (recogniser.test(file, ending)) {
      return recogniser.reason
        ? { kind: recogniser.kind, reason: recogniser.reason }
        : { kind: recogniser.kind };
    }
  }
  return { kind: "unreadable", reason: "unknown" };
}

/** One thing to import, as a row under "Just now": its files and what they are. */
export interface ImportGroup<F> {
  kind: ImportKind;
  reason?: UnreadableReason;
  files: F[];
}

/**
 * What one drop (or one choice of files) becomes: every photo together, as the pages of one recipe
 * (Fennl's guess at several recipes comes later, U55 part 2), and every other file on its own.
 */
export function groupDrop<F>(files: { file: F; recognised: Recognised }[]): ImportGroup<F>[] {
  const groups: ImportGroup<F>[] = [];
  let photos: ImportGroup<F> | null = null;
  for (const { file, recognised } of files) {
    if (recognised.kind === "photo") {
      if (!photos) {
        photos = { kind: "photo", files: [] };
        groups.push(photos);
      }
      photos.files.push(file);
      continue;
    }
    groups.push(
      recognised.reason
        ? { kind: recognised.kind, reason: recognised.reason, files: [file] }
        : { kind: recognised.kind, files: [file] },
    );
  }
  return groups;
}

/** A web address on its own (pasted or dropped), else null. */
export function webAddress(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}
