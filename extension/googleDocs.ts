import { googleDocId, googleDocWordUrl } from "../shared/googleDocs";
import { photosAllowed } from "./capture";

// A Google Doc given to Fennl's Import page (U55 part 4, owner's choice 2026-12-08): the extension
// asks Google for it as a Word file, with the person's own Google sign-in in this browser, and
// hands the file to the page, which reads it as any Word file. Fennl's server never sees the
// person's Google account. Reaching docs.google.com needs the all-sites permission.

/** A Word file of at most this size (Fennl's documents take 20 MB). */
const MAX_BYTES = 20 * 1024 * 1024;

export type GoogleDocAnswer =
  | { name: string; base64: string }
  | { problem: "not_a_doc" | "permission" | "signed_out" | "not_found" | "too_large" | "offline" };

/** The file's name from Google's answer ("Grandma's rolls.docx"), else a plain one. */
function fileName(res: Response): string {
  const header = res.headers.get("content-disposition") ?? "";
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (utf8) {
    try {
      return decodeURIComponent(utf8);
    } catch {
      // Fall through to the plain name.
    }
  }
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? "Google Doc.docx";
}

export async function fetchGoogleDoc(url: string): Promise<GoogleDocAnswer> {
  const id = googleDocId(url);
  if (!id) return { problem: "not_a_doc" };
  if (!(await photosAllowed())) return { problem: "permission" };
  let res: Response;
  try {
    res = await fetch(googleDocWordUrl(id), { credentials: "include" });
  } catch {
    return { problem: "offline" };
  }
  // Signed out (or not allowed to read it), Google answers with a web page, not a Word file.
  const type = res.headers.get("content-type") ?? "";
  if (res.status === 404) return { problem: "not_found" };
  if (!res.ok || type.includes("text/html")) return { problem: "signed_out" };
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_BYTES) return { problem: "too_large" };
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { name: fileName(res), base64: btoa(text) };
}
