// Apple's property lists (U55 part 3), as Safari saves a page (.webarchive) and macOS a link
// (.webloc): the binary form ("bplist00") and the XML form. Only what those files use is read:
// dictionaries, arrays, strings, data, numbers and true or false. No dependency.

export type PlistValue =
  string | number | boolean | null | Uint8Array | PlistValue[] | { [key: string]: PlistValue };

const BINARY = [0x62, 0x70, 0x6c, 0x69, 0x73, 0x74, 0x30, 0x30]; // "bplist00"

export function isBinaryPlist(bytes: Uint8Array): boolean {
  return BINARY.every((b, i) => bytes[i] === b);
}

/** A property list, binary or XML; null when the bytes aren't one Fennl can read. */
export function readPlist(bytes: Uint8Array): PlistValue | null {
  try {
    if (isBinaryPlist(bytes)) return binaryPlist(bytes);
    const text = new TextDecoder().decode(bytes);
    if (/<plist\b/.test(text)) return xmlPlist(text);
  } catch {
    // Damaged: not one Fennl can read.
  }
  return null;
}

function binaryPlist(bytes: Uint8Array): PlistValue {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length;
  if (end < 40) throw new Error("short");
  const offsetSize = view.getUint8(end - 26);
  const refSize = view.getUint8(end - 25);
  const count = Number(view.getBigUint64(end - 24));
  const top = Number(view.getBigUint64(end - 16));
  const table = Number(view.getBigUint64(end - 8));
  const uint = (at: number, size: number) => {
    let n = 0;
    for (let i = 0; i < size; i++) n = n * 256 + (bytes[at + i] ?? 0);
    return n;
  };
  const offsetOf = (ref: number) => uint(table + ref * offsetSize, offsetSize);
  const depth = { now: 0 };

  const read = (ref: number): PlistValue => {
    if (ref >= count || ++depth.now > 64) throw new Error("bad");
    try {
      const at = offsetOf(ref);
      const marker = bytes[at] ?? 0;
      const kind = marker >> 4;
      const low = marker & 0x0f;
      // A length: the low nibble, or an integer object after the marker.
      const length = (): [number, number] => {
        if (low !== 0x0f) return [low, at + 1];
        const size = 1 << ((bytes[at + 1] ?? 0) & 0x0f);
        return [uint(at + 2, size), at + 2 + size];
      };
      switch (kind) {
        case 0x0:
          return low === 0x09 ? true : low === 0x08 ? false : null;
        case 0x1:
          return uint(at + 1, 1 << low);
        case 0x2:
          return low === 3 ? view.getFloat64(at + 1) : view.getFloat32(at + 1);
        case 0x4: {
          const [n, from] = length();
          return bytes.slice(from, from + n);
        }
        case 0x5: {
          const [n, from] = length();
          return String.fromCharCode(...bytes.subarray(from, from + n));
        }
        case 0x6: {
          const [n, from] = length();
          let text = "";
          for (let i = 0; i < n; i++) text += String.fromCharCode(view.getUint16(from + i * 2));
          return text;
        }
        case 0xa: {
          const [n, from] = length();
          return Array.from({ length: n }, (_, i) => read(uint(from + i * refSize, refSize)));
        }
        case 0xd: {
          const [n, from] = length();
          const dict: { [key: string]: PlistValue } = {};
          for (let i = 0; i < n; i++) {
            const key = read(uint(from + i * refSize, refSize));
            if (typeof key === "string") {
              dict[key] = read(uint(from + (n + i) * refSize, refSize));
            }
          }
          return dict;
        }
        default:
          return null;
      }
    } finally {
      depth.now -= 1;
    }
  };
  return read(top);
}

const unescape = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

function xmlPlist(text: string): PlistValue {
  const tokens = text.match(/<[^>]+>|[^<]+/g) ?? [];
  let at = tokens.findIndex((t) => /^<plist\b/.test(t)) + 1;
  const next = (): string => tokens[at++] ?? "";
  const value = (open: string): PlistValue => {
    const tag = /^<(\w+)/.exec(open)?.[1] ?? "";
    if (open.endsWith("/>")) return tag === "true" ? true : tag === "false" ? false : "";
    if (tag === "dict" || tag === "array") {
      const items: PlistValue[] = [];
      const dict: { [key: string]: PlistValue } = {};
      let key: string | null = null;
      for (let t = next(); t && t !== `</${tag}>`; t = next()) {
        if (!t.startsWith("<")) continue;
        if (t === "<key>") {
          key = unescape(next());
          next();
          continue;
        }
        const v = value(t);
        if (tag === "array") items.push(v);
        else if (key !== null) dict[key] = v;
        key = null;
      }
      return tag === "array" ? items : dict;
    }
    let inner = "";
    for (let t = next(); t && t !== `</${tag}>`; t = next()) inner += t;
    if (tag === "string") return unescape(inner);
    if (tag === "integer" || tag === "real") return Number(inner);
    if (tag === "data") {
      return Uint8Array.from(atob(inner.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
    }
    return unescape(inner);
  };
  for (let t = next(); t; t = next()) if (t.startsWith("<") && !t.startsWith("</")) return value(t);
  return null;
}
