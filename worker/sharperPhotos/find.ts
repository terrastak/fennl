import { fetchableImageUrl } from "../../shared/importJobs";
import { ABSOLUTE_MAX_IMAGE_BYTES, detectImageType } from "../../shared/images";
import { readWebRecipes } from "../../shared/webRecipe";
import {
  SHARPER_PHOTO_RULES,
  siteAnswer,
  type SharperPhotoDetail,
} from "../../shared/sharperPhotos";
import { readCapped } from "../body";
import { FENNL_AGENT, IMAGE_ACCEPT, PAGE_ACCEPT, fetchFromWeb } from "../images/webFetch";

// Finding the sharp photo for a recipe imported from Paprika (U44), in the owner's order
// (2026-12-05): the photo's own address first; when that's gone, the photo the recipe's page shows
// now (sites move photos while the page stays). A site that turns Fennl away is left for the
// Chrome extension (part 2), which asks from the person's own browser.

/** What the server found. */
export type Found =
  | { got: "photo"; bytes: Uint8Array; contentType: string; from: "photo" | "page"; url: string }
  | { got: "refused"; detail: SharperPhotoDetail; foundUrl: string | null }
  | { got: "gone"; detail: SharperPhotoDetail; foundUrl: string | null }
  | { got: "later"; detail: SharperPhotoDetail };

type Fetched =
  { kind: "ok"; bytes: Uint8Array; contentType: string } | { kind: "refused" | "gone" | "later" };

/** One photo: its bytes when they're really a photo, else what the site's answer means. */
async function fetchImage(address: string, ownHosts: string[]): Promise<Fetched> {
  const url = fetchableImageUrl(address, ownHosts);
  if (!url) return { kind: "gone" };
  let response: Response | null;
  try {
    response = await fetchFromWeb(url, ownHosts, { accept: IMAGE_ACCEPT, userAgent: FENNL_AGENT });
  } catch {
    return { kind: "later" };
  }
  if (!response) return { kind: "gone" };
  if (!response.ok) {
    await response.body?.cancel();
    return { kind: siteAnswer(response.status) };
  }
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > ABSOLUTE_MAX_IMAGE_BYTES) {
    await response.body?.cancel();
    return { kind: "gone" };
  }
  const bytes = await readCapped(response, ABSOLUTE_MAX_IMAGE_BYTES);
  // Too big, or not a photo at all (a site's "not found" page answered with 200).
  const contentType = bytes ? detectImageType(bytes) : null;
  if (!bytes || !contentType) return { kind: "gone" };
  return { kind: "ok", bytes, contentType };
}

type Page = { kind: "ok"; html: string; url: string } | { kind: "refused" | "gone" | "later" };

/** The recipe's page, as text, when it is one. */
async function fetchPage(address: string, ownHosts: string[]): Promise<Page> {
  const url = fetchableImageUrl(address, ownHosts);
  if (!url) return { kind: "gone" };
  let response: Response | null;
  try {
    response = await fetchFromWeb(url, ownHosts, { accept: PAGE_ACCEPT, userAgent: FENNL_AGENT });
  } catch {
    return { kind: "later" };
  }
  if (!response) return { kind: "gone" };
  if (!response.ok) {
    await response.body?.cancel();
    return { kind: siteAnswer(response.status) };
  }
  if (!/html/i.test(response.headers.get("content-type") ?? "")) {
    await response.body?.cancel();
    return { kind: "gone" };
  }
  const bytes = await readCapped(response, SHARPER_PHOTO_RULES.pageBytes);
  if (!bytes) return { kind: "gone" };
  return { kind: "ok", html: new TextDecoder().decode(bytes), url: response.url || url.toString() };
}

/** The photo a recipe page shows for its recipe (its first, which is the cover), if any. */
export function pagePhotoUrl(html: string, pageUrl: string): string | null {
  for (const draft of readWebRecipes(html, pageUrl)) {
    for (const photo of draft.photos) {
      const url = draft.inputs[photo.input]?.url;
      if (url && /^https?:/i.test(url)) return url;
    }
  }
  return null;
}

/** Finds the recipe's sharp photo, or why there isn't one now. */
export async function findSharperPhoto(
  photoUrl: string,
  pageUrl: string | null,
  ownHosts: string[],
): Promise<Found> {
  const photo = await fetchImage(photoUrl, ownHosts);
  if (photo.kind === "ok") {
    return {
      got: "photo",
      bytes: photo.bytes,
      contentType: photo.contentType,
      from: "photo",
      url: photoUrl,
    };
  }
  if (photo.kind === "refused") return { got: "refused", detail: "photo_refused", foundUrl: null };
  // The photo's address is gone, or the site didn't answer: the recipe's page, now.
  if (!pageUrl) {
    return photo.kind === "gone"
      ? { got: "gone", detail: "no_page", foundUrl: null }
      : { got: "later", detail: "unreachable" };
  }
  const page = await fetchPage(pageUrl, ownHosts);
  if (page.kind !== "ok") {
    if (page.kind === "refused") return { got: "refused", detail: "page_refused", foundUrl: null };
    if (page.kind === "gone" && photo.kind === "gone") {
      return { got: "gone", detail: "page_gone", foundUrl: null };
    }
    return { got: "later", detail: "unreachable" };
  }
  const found = pagePhotoUrl(page.html, page.url);
  if (!found) return { got: "gone", detail: "page_no_photo", foundUrl: null };
  const again = await fetchImage(found, ownHosts);
  if (again.kind === "ok") {
    return {
      got: "photo",
      bytes: again.bytes,
      contentType: again.contentType,
      from: "page",
      url: found,
    };
  }
  if (again.kind === "refused") return { got: "refused", detail: "found_refused", foundUrl: found };
  if (again.kind === "gone") return { got: "gone", detail: "found_gone", foundUrl: found };
  return { got: "later", detail: "unreachable" };
}
