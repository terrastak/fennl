// Google Docs (U55 part 4, owner's choice 2026-12-08): a doc's link pasted or dropped, or Google
// Drive for desktop's .gdoc shortcut dropped, is fetched as a Word file by the browser extension
// with the person's own Google sign-in, then read as any Word file. Without the extension, the
// row says how to download it as Word. A .gdoc file holds only the doc's id (as JSON, "doc_id"
// and often "url"; checked 2026-12-08 on fileinfo.com and The National Archives' PRONOM record),
// never its words.

const DOC_ID = /^[A-Za-z0-9_-]{20,}$/;

/** A Google Docs document's id from its address, or null for any other address. */
export function googleDocId(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.hostname !== "docs.google.com") return null;
  const id = /^\/document\/(?:u\/\d+\/)?d\/([^/]+)/.exec(url.pathname)?.[1];
  return id && DOC_ID.test(id) ? id : null;
}

/** The doc a .gdoc shortcut points to, as its address; null when it holds none. */
export function googleDocFromShortcut(bytes: Uint8Array): string | null {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, 64 * 1024)));
  } catch {
    return null;
  }
  const record = (data ?? {}) as { doc_id?: unknown; url?: unknown };
  if (typeof record.url === "string" && googleDocId(record.url)) return record.url;
  if (typeof record.doc_id === "string" && DOC_ID.test(record.doc_id)) {
    return `https://docs.google.com/document/d/${record.doc_id}/edit`;
  }
  return null;
}

/** Where Google gives a doc as a Word file, to someone signed in who may read it. */
export function googleDocWordUrl(id: string): string {
  return `https://docs.google.com/document/d/${id}/export?format=docx`;
}
