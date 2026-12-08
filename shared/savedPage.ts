import { readPlist } from "./plist";

// Web pages saved from a browser in one file (U55 part 3, owner's choices 2026-12-08), opened on
// the device into the page's HTML and address, then read as any saved page: Safari's .webarchive
// (a property list holding the page and its parts) and Chrome's and Edge's .mhtml (the page and
// its parts as one email-style message). A plain .html page needs nothing of this.

export interface SavedPage {
  html: string;
  /** The page's own address, when the file says it. */
  url: string | null;
}

const charsetDecoder = (charset: string | null | undefined) => {
  try {
    return new TextDecoder(charset?.trim() || "utf-8");
  } catch {
    return new TextDecoder("utf-8");
  }
};

/** Safari's .webarchive: its main page. Null when it isn't one. */
export function webarchivePage(bytes: Uint8Array): SavedPage | null {
  const plist = readPlist(bytes);
  if (!plist || typeof plist !== "object" || Array.isArray(plist) || plist instanceof Uint8Array) {
    return null;
  }
  const main = plist.WebMainResource;
  if (!main || typeof main !== "object" || Array.isArray(main) || main instanceof Uint8Array) {
    return null;
  }
  const data = main.WebResourceData;
  if (!(data instanceof Uint8Array)) return null;
  const encoding =
    typeof main.WebResourceTextEncodingName === "string" ? main.WebResourceTextEncodingName : null;
  const url = typeof main.WebResourceURL === "string" ? main.WebResourceURL : null;
  return { html: charsetDecoder(encoding).decode(data), url: webUrl(url) };
}

/** A header's value in a block of headers ("Content-Type"), folded lines joined. */
function header(block: string, name: string): string | null {
  const unfolded = block.replace(/\r?\n[ \t]+/g, " ");
  const match = new RegExp(`^${name}:[ \\t]*(.*)$`, "im").exec(unfolded);
  return match?.[1]?.trim() ?? null;
}

const param = (value: string | null, name: string) =>
  value ? (new RegExp(`${name}="?([^";]+)"?`, "i").exec(value)?.[1] ?? null) : null;

/** Quoted-printable text as bytes. */
function quotedPrintable(text: string): Uint8Array {
  const joined = text.replace(/=\r?\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < joined.length; i++) {
    const ch = joined.charCodeAt(i);
    const hex = joined.slice(i + 1, i + 3);
    if (ch === 0x3d && /^[0-9a-f]{2}$/i.test(hex)) {
      out.push(parseInt(hex, 16));
      i += 2;
    } else out.push(ch & 0xff);
  }
  return new Uint8Array(out);
}

/** Chrome's and Edge's .mhtml (or .mht): its first web page. Null when it isn't one. */
export function mhtmlPage(bytes: Uint8Array): SavedPage | null {
  // Headers and the parts' own headers are plain ASCII; read as Latin-1 to keep every byte.
  const text = new TextDecoder("latin1").decode(bytes);
  const split = text.search(/\r?\n\r?\n/);
  if (split < 0) return null;
  const top = text.slice(0, split);
  const boundary = param(header(top, "Content-Type"), "boundary");
  if (!boundary) return null;
  const pageAddress = header(top, "Snapshot-Content-Location");
  for (const part of text.split(`--${boundary}`).slice(1)) {
    const gap = part.search(/\r?\n\r?\n/);
    if (gap < 0) continue;
    const head = part.slice(0, gap);
    const type = header(head, "Content-Type") ?? "";
    if (!/^text\/html\b/i.test(type)) continue;
    const body = part
      .slice(gap)
      .replace(/^\r?\n\r?\n/, "")
      .replace(/\r?\n$/, "");
    const encoding = (header(head, "Content-Transfer-Encoding") ?? "").toLowerCase();
    let raw: Uint8Array;
    if (encoding === "base64") {
      try {
        raw = Uint8Array.from(atob(body.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
      } catch {
        continue;
      }
    } else if (encoding === "quoted-printable") {
      raw = quotedPrintable(body);
    } else {
      raw = Uint8Array.from(body, (c) => c.charCodeAt(0) & 0xff);
    }
    const html = charsetDecoder(param(type, "charset")).decode(raw);
    return { html, url: webUrl(header(head, "Content-Location") ?? pageAddress) };
  }
  return null;
}

/** An address kept only when it's a web page's. */
function webUrl(url: string | null | undefined): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}
