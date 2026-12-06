import { isImageHash } from "./images";
import { RECIPE_RULES, isId } from "./recipe";

// Sharper photos for recipes imported from Paprika (U44, owner's choices 2026-12-05). A Paprika
// export holds only Paprika's small copy of a cover (about 280 px), but it keeps the address of
// the photo the recipe's site showed. Fennl fetches that photo through its own server (or, when
// the address is gone, the photo the recipe's page shows now) and puts it in the cover's place
// when it's bigger and the same picture, quietly, with no progress bar. A switch in Settings ›
// Recipes turns it off. Part 2: the Chrome extension fetches what sites refuse to servers, from
// the person's own Chrome in the background, and hands it to Fennl; a device then checks it and
// puts it in place as in part 1.

/**
 * Where a recipe stands:
 * - waiting: to be tried (again, once `nextTryAt` comes).
 * - refused: the site turned Fennl's server away; waits for the extension (part 2), which hands
 *   the photo over (back to waiting, `heldAt` set) or says it couldn't have it either (failed).
 * - replaced: the sharp photo is the cover now.
 * - kept: a photo was found, but Paprika's stays (not the same picture, not bigger, or the
 *   cover is no longer Paprika's).
 * - failed: nothing to be had (the photo and the page are gone), after a few tries.
 */
export const SHARPER_PHOTO_STATES = ["waiting", "refused", "replaced", "kept", "failed"] as const;
export type SharperPhotoState = (typeof SHARPER_PHOTO_STATES)[number];

/** What a device found when it had the photo, reported when it's done with it. */
export const SHARPER_PHOTO_RESULTS = [
  "replaced",
  "not_same",
  "not_bigger",
  "photo_gone",
  "unusable",
] as const;
export type SharperPhotoResult = (typeof SHARPER_PHOTO_RESULTS)[number];

/** Why a recipe is in its state, as the server saw it. */
export type SharperPhotoDetail =
  | "photo_refused"
  | "page_refused"
  | "found_refused"
  | "no_page"
  | "page_gone"
  | "page_no_photo"
  | "found_gone"
  | "unreachable"
  | BrowserFailure
  /** The extension tried a few times and never said how it went. */
  | "browser_unreachable"
  /** The photo the extension handed over. */
  | "browser"
  | SharperPhotoResult;

/** What the extension reports when it couldn't have the photo from the person's Chrome either. */
export const BROWSER_FAILURES = ["browser_refused", "browser_gone", "browser_no_photo"] as const;
export type BrowserFailure = (typeof BROWSER_FAILURES)[number];

export const SHARPER_PHOTO_RULES = {
  /** Recipes noted in one request. */
  notePerRequest: 500,
  /** Recipes handed to a device at a time. */
  duePerRequest: 20,
  /** Tries before giving up on a site that couldn't be reached. */
  maxTries: 3,
  /** Waits between tries: a day, then two. */
  retryAfterMs: 24 * 60 * 60 * 1000,
  /** A device fetching a photo has it to itself this long. */
  claimMs: 5 * 60 * 1000,
  /** Photos a person's devices may fetch through the server a minute (Fennl's own backstop). */
  fetchesPerMinute: 600,
  /**
   * Being polite to recipe sites without waiting for nothing (owner's wishes 2026-12-06: "don't
   * artificially slow it down unless there is a good reason to"; "all websites from different
   * domains can be worked on at once ... we'd only rate limit to keep any one website from being
   * overwhelmed"): one website is asked for at most one photo a second; different websites at
   * the same time.
   */
  siteGapMs: 1000,
  /**
   * Recipes a device works on at once, each from a different website: the only other limit, so
   * Fennl stays quick while each full-size photo is opened and compared on the device.
   */
  atOnce: 6,
  /** The same for the extension, which only downloads photos and hands them over. */
  browserAtOnce: 8,
  /** All of Fennl together asks one website at most this many times a second. */
  siteFetchesPerSecond: 2,
  /** A recipe page read for its photo is at most this big. */
  pageBytes: 3 * 1024 * 1024,
  /**
   * A cover no larger than this on its longest side is taken to be Paprika's small copy (about
   * 280 px), worth replacing. Fennl's own list copies are 480 px.
   */
  smallCoverEdge: 480,
  /** The web photo's longest side must be at least this many times the cover's. */
  biggerBy: 1.5,
  /** Recipes handed to the extension at a time (U44 part 2). */
  browserPerRequest: 20,
  /** The extension has a recipe to itself this long. */
  browserClaimMs: 10 * 60 * 1000,
  /** Times the extension is given a recipe before it's left. */
  maxBrowserTries: 3,
  /** Photos and pages an extension may hand over a minute (Fennl's own backstop). */
  browserPerMinute: 600,
} as const;

/** Where a photo the extension handed over waits in R2: `sharper/<recipe id>`. */
export const SHARPER_HELD_PREFIX = "sharper/";

/** A recipe for the extension to fetch from the person's Chrome. */
export interface SharperPhotoForBrowser {
  recipeId: string;
  /** What to try first: the photo's own address, or the photo found on the page, or the page. */
  start: "photo" | "found" | "page";
  photoUrl: string;
  /** The recipe's page, read for its photo when the first try is gone. */
  pageUrl: string | null;
  /** The photo the page shows now, when Fennl's server read the page and its photo refused it. */
  foundUrl: string | null;
}

/** Where the extension starts, from why Fennl's server was turned away. */
export function browserStart(
  detail: string | null,
  foundUrl: string | null,
): SharperPhotoForBrowser["start"] {
  if (detail === "found_refused" && foundUrl) return "found";
  if (detail === "page_refused") return "page";
  return "photo";
}

/** A recipe whose cover may be replaced, as the import notes it. */
export interface SharperPhotoCandidate {
  recipeId: string;
  /** The cover now (Paprika's small copy, as stored in Fennl). */
  imageHash: string;
  /** Paprika's `image_url`. */
  photoUrl: string;
  /** Paprika's `source_url`, when it's a web address. */
  pageUrl: string | null;
}

/** A recipe a device may work on now. */
export interface SharperPhotoDue {
  recipeId: string;
  imageHash: string;
  /** The website its photo is fetched from first, for spacing requests to it. */
  site: string;
}

/** The website of an address (its host name), for spacing requests to it. */
export function siteOf(address: string): string {
  try {
    return new URL(address).hostname.toLowerCase();
  } catch {
    return address;
  }
}

/**
 * Which recipe to work on next: the first whose website isn't being asked already and was last
 * asked at least `siteGapMs` ago. Otherwise none, and how long until one may be.
 */
export function nextBySite<T>(
  queue: readonly T[],
  siteFor: (item: T) => string,
  busy: ReadonlySet<string>,
  lastAsked: ReadonlyMap<string, number>,
  now: number,
): { item: T; waitMs: 0 } | { item: null; waitMs: number } {
  let waitMs = Infinity;
  for (const item of queue) {
    const site = siteFor(item);
    if (busy.has(site)) {
      waitMs = Math.min(waitMs, SHARPER_PHOTO_RULES.siteGapMs);
      continue;
    }
    const ready = (lastAsked.get(site) ?? -Infinity) + SHARPER_PHOTO_RULES.siteGapMs;
    if (ready <= now) return { item, waitMs: 0 };
    waitMs = Math.min(waitMs, ready - now);
  }
  return { item: null, waitMs: Number.isFinite(waitMs) ? waitMs : 0 };
}

/** A web address Fennl might fetch: http or https, within the recipe rules' length. */
export function webAddress(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > RECIPE_RULES.urlLength) {
    return null;
  }
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** POST /api/sharper-photos: `{items}`, checked. Null when it isn't one. */
export function noteRequest(body: unknown): SharperPhotoCandidate[] | null {
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  if (items.length > SHARPER_PHOTO_RULES.notePerRequest) return null;
  const out: SharperPhotoCandidate[] = [];
  for (const item of items as Record<string, unknown>[]) {
    if (typeof item !== "object" || item === null) return null;
    const photoUrl = webAddress(item.photoUrl);
    const pageUrl = item.pageUrl === null ? null : webAddress(item.pageUrl);
    if (!isId(item.recipeId) || !isImageHash(item.imageHash) || !photoUrl) return null;
    if (item.pageUrl !== null && !pageUrl) return null;
    out.push({ recipeId: item.recipeId, imageHash: item.imageHash, photoUrl, pageUrl });
  }
  return out;
}

/** What a site's answer means for trying again: turned away, gone for good, or try later. */
export function siteAnswer(status: number): "refused" | "gone" | "later" {
  if (status === 401 || status === 403 || status === 451) return "refused";
  if (status === 404 || status === 410) return "gone";
  return "later";
}

/** Whether a cover is small enough to be Paprika's copy, worth replacing. */
export function isSmallCover(size: { width: number; height: number }): boolean {
  return Math.max(size.width, size.height) <= SHARPER_PHOTO_RULES.smallCoverEdge;
}

/** Whether the web photo is enough bigger than the cover to be worth putting in its place. */
export function isBiggerPhoto(
  photo: { width: number; height: number },
  cover: { width: number; height: number },
): boolean {
  return (
    Math.max(photo.width, photo.height) >=
    Math.max(cover.width, cover.height) * SHARPER_PHOTO_RULES.biggerBy
  );
}
