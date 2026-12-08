// Older Word files (.doc, Word 97 to 2003; U55 part 3, owner's choice 2026-12-08: text only, read
// on the device as .docx is). No dependency: a .doc file is a "compound file" (a small file
// system of streams), and its text is found through the table of text pieces Word keeps. Formats
// as Microsoft publishes them: [MS-CFB] (the compound file) and [MS-DOC] (the Word document: its
// File Information Block, and the Clx with the piece table). Pictures aren't taken out.

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN = 0xfffffffe;
const FREE = 0xffffffff;

/** Whether bytes start like a compound file (old Word, Excel and PowerPoint files). */
export function isCompoundFile(bytes: Uint8Array): boolean {
  return SIGNATURE.every((b, i) => bytes[i] === b);
}

/** The named streams of a compound file. Throws "not_a_document" when it isn't one. */
function compoundStreams(bytes: Uint8Array): Map<string, Uint8Array> {
  if (!isCompoundFile(bytes) || bytes.length < 512) throw new Error("not_a_document");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const sectorSize = 1 << u16(0x1e);
  const miniSize = 1 << u16(0x20);
  if (sectorSize !== 512 && sectorSize !== 4096) throw new Error("not_a_document");
  const sectorAt = (n: number) => (n + 1) * sectorSize;
  const sectorCount = Math.floor((bytes.length - sectorSize) / sectorSize);

  // Where the FAT's own sectors are: the first 109 in the header, the rest in DIFAT sectors.
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = u32(0x4c + i * 4);
    if (s !== FREE && s < sectorCount) fatSectors.push(s);
  }
  let difat = u32(0x44);
  for (
    let guard = 0;
    difat !== END_OF_CHAIN && difat < sectorCount && guard < sectorCount;
    guard++
  ) {
    const base = sectorAt(difat);
    const per = sectorSize / 4 - 1;
    for (let i = 0; i < per; i++) {
      const s = u32(base + i * 4);
      if (s !== FREE && s < sectorCount) fatSectors.push(s);
    }
    difat = u32(base + per * 4);
  }
  const fat: number[] = [];
  for (const s of fatSectors) {
    const base = sectorAt(s);
    for (let i = 0; i < sectorSize / 4; i++) fat.push(u32(base + i * 4));
  }

  /** A chain of sectors (of `source`, the file itself unless given), as one run of bytes. */
  const chain = (
    start: number,
    table: number[],
    size: number,
    at: (n: number) => number,
    limit: number,
    source: Uint8Array = bytes,
  ) => {
    const parts: Uint8Array[] = [];
    const seen = new Set<number>();
    for (
      let s = start;
      s !== END_OF_CHAIN && s < limit && !seen.has(s);
      s = table[s] ?? END_OF_CHAIN
    ) {
      seen.add(s);
      parts.push(source.subarray(at(s), at(s) + size));
    }
    const out = new Uint8Array(parts.length * size);
    parts.forEach((p, i) => out.set(p, i * size));
    return out;
  };
  const read = (start: number) => chain(start, fat, sectorSize, sectorAt, sectorCount);

  const directory = read(u32(0x30));
  const dir = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  const entries: { name: string; type: number; start: number; size: number }[] = [];
  for (let at = 0; at + 128 <= directory.length; at += 128) {
    const nameBytes = dir.getUint16(at + 64, true);
    let name = "";
    for (let i = 0; i + 2 < nameBytes && i < 64; i += 2) {
      name += String.fromCharCode(dir.getUint16(at + i, true));
    }
    entries.push({
      name,
      type: dir.getUint8(at + 66),
      start: dir.getUint32(at + 116, true),
      size: dir.getUint32(at + 120, true),
    });
  }
  const root = entries.find((e) => e.type === 5);
  if (!root) throw new Error("not_a_document");
  const cutoff = u32(0x38);
  const miniFat: number[] = [];
  if (u32(0x3c) !== END_OF_CHAIN) {
    const raw = read(u32(0x3c));
    const view2 = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    for (let i = 0; i + 4 <= raw.length; i += 4) miniFat.push(view2.getUint32(i, true));
  }
  const miniStream = read(root.start);
  const miniCount = Math.floor(miniStream.length / miniSize);

  const streams = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (entry.type !== 2) continue;
    const data =
      entry.size < cutoff
        ? chain(entry.start, miniFat, miniSize, (n) => n * miniSize, miniCount, miniStream)
        : read(entry.start);
    streams.set(entry.name, data.subarray(0, entry.size));
  }
  return streams;
}

const CP1252 = new TextDecoder("windows-1252");
const UTF16 = new TextDecoder("utf-16le");

/**
 * An older Word file's text: the main document's text (not headers, footnotes or comments),
 * paragraphs as lines, tabs kept, fields as the result they show. Throws "not_a_document" when
 * the file isn't a Word document Fennl can read (an encrypted one, say, or a very old one).
 */
export function docText(bytes: Uint8Array): string {
  const streams = compoundStreams(bytes);
  const word = streams.get("WordDocument");
  if (!word || word.length < 0x1aa) throw new Error("not_a_document");
  const fib = new DataView(word.buffer, word.byteOffset, word.byteLength);
  if (fib.getUint16(0, true) !== 0xa5ec) throw new Error("not_a_document");
  const flags = fib.getUint16(0x0a, true);
  if (flags & 0x0100) throw new Error("not_a_document"); // encrypted
  const table = streams.get(flags & 0x0200 ? "1Table" : "0Table");
  if (!table) throw new Error("not_a_document");
  const ccpText = fib.getInt32(0x4c, true);
  const fcClx = fib.getUint32(0x1a2, true);
  const lcbClx = fib.getUint32(0x1a6, true);
  if (lcbClx === 0 || fcClx + lcbClx > table.length) throw new Error("not_a_document");
  const clx = new DataView(table.buffer, table.byteOffset + fcClx, lcbClx);

  // Formatting entries (0x01) come first; the piece table (0x02) after them.
  let at = 0;
  while (at < lcbClx && clx.getUint8(at) === 0x01) at += 3 + clx.getUint16(at + 1, true);
  if (at >= lcbClx || clx.getUint8(at) !== 0x02) throw new Error("not_a_document");
  const lcb = clx.getUint32(at + 1, true);
  const plc = at + 5;
  const pieces = Math.floor((lcb - 4) / 12);
  if (pieces <= 0 || plc + lcb > lcbClx) throw new Error("not_a_document");

  let text = "";
  for (let i = 0; i < pieces && text.length < ccpText; i++) {
    const cpStart = clx.getUint32(plc + i * 4, true);
    const cpEnd = clx.getUint32(plc + (i + 1) * 4, true);
    const count = Math.max(0, cpEnd - cpStart);
    const pcd = plc + (pieces + 1) * 4 + i * 8;
    const fc = clx.getUint32(pcd + 2, true);
    const compressed = (fc & 0x40000000) !== 0;
    if (compressed) {
      const from = (fc & 0x3fffffff) / 2;
      text += CP1252.decode(word.subarray(from, from + count));
    } else {
      text += UTF16.decode(word.subarray(fc, fc + count * 2));
    }
  }
  return wordChars(text.slice(0, Math.max(0, ccpText)));
}

/**
 * Word's special characters as text: paragraph marks and breaks as lines, a table's cells as tabs
 * and its rows as lines, a field as the result it shows (not its code), pictures left out.
 */
function wordChars(raw: string): string {
  let out = "";
  // Fields nest: 0x13 starts one, 0x14 ends its code, 0x15 ends it.
  const fields: boolean[] = [];
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code === 0x13) {
      fields.push(true);
      continue;
    }
    if (code === 0x14) {
      if (fields.length > 0) fields[fields.length - 1] = false;
      continue;
    }
    if (code === 0x15) {
      fields.pop();
      continue;
    }
    if (fields.some(Boolean)) continue; // inside a field's code
    if (code === 0x0d || code === 0x0b || code === 0x0c) out += "\n";
    else if (code === 0x07) out += "\t";
    else if (code === 0x09) out += "\t";
    else if (code === 0x1e)
      out += "-"; // a hyphen that never breaks
    else if (code === 0x1f)
      continue; // a hyphen shown only at a line's end
    else if (code === 0xa0) out += " ";
    else if (code < 0x20)
      continue; // pictures, drawn objects, notes' marks
    else out += ch;
  }
  // A table row ends in a cell mark and a row mark: a stray tab before the line's end.
  return out.replace(/\t+\n/g, "\n");
}
