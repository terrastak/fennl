import { ABSOLUTE_MAX_IMAGE_BYTES } from "../shared/images";
import {
  SHARPER_PHOTO_RULES,
  nextBySite,
  siteAnswer,
  siteOf,
  type BrowserFailure,
  type SharperPhotoForBrowser,
} from "../shared/sharperPhotos";
import { photosAllowed } from "./capture";
import { ORIGIN, savedConnection, type Connection } from "./connection";

// Sharper photos for recipes imported from Paprika, part 2 (U44, owner's choices 2026-12-05).
// Some sites (Food Network, for one) refuse photo downloads from Fennl's server but not from a
// person's browser. Every minute while Chrome is open (background.ts), with nothing to press,
// the extension asks Fennl for a few such recipes, fetches each photo here (or, when its address is
// gone, the photo the recipe's page shows now) and hands it to Fennl. Fennl then checks it's the
// same picture and bigger and puts it in place, as with the photos its server fetched. Only with
// the "Allow photos from any site" permission (asked when connecting, E6).

/** Each site gets this long to answer (Chrome stops a background script waiting 30 seconds). */
const SITE_TIMEOUT_MS = 20_000;

type Got = { kind: "ok"; body: Blob } | { kind: "refused" | "gone" | "later" };

async function fromSite(url: string, accept: string, maxBytes: number): Promise<Got> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { accept }, signal: AbortSignal.timeout(SITE_TIMEOUT_MS) });
  } catch {
    return { kind: "later" };
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return { kind: siteAnswer(res.status) };
  }
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    return { kind: "gone" };
  }
  try {
    const body = await res.blob();
    return body.size === 0 || body.size > maxBytes ? { kind: "gone" } : { kind: "ok", body };
  } catch {
    return { kind: "later" };
  }
}

const photo = (url: string) =>
  fromSite(url, "image/avif,image/webp,image/*,*/*;q=0.8", ABSOLUTE_MAX_IMAGE_BYTES);
const page = (url: string) => fromSite(url, "text/html,*/*;q=0.8", SHARPER_PHOTO_RULES.pageBytes);

class FennlUnavailable extends Error {}

function toFennl(connection: Connection, path: string, init: RequestInit = {}) {
  return fetch(`${ORIGIN}/api/extension/sharper-photos${path}`, {
    ...init,
    headers: { ...init.headers, authorization: `Bearer ${connection.key}` },
    credentials: "omit",
  }).catch(() => {
    throw new FennlUnavailable();
  });
}

/** Hands the photo to Fennl; "gone" when Fennl says it isn't a photo after all. */
async function handOver(connection: Connection, recipeId: string, body: Blob) {
  const res = await toFennl(connection, `/${encodeURIComponent(recipeId)}/photo`, {
    method: "POST",
    headers: { "content-type": "application/octet-stream" },
    body,
  });
  if (res.status === 415 || res.status === 413) return "gone";
  if (!res.ok && res.status !== 404) throw new FennlUnavailable();
  return "done";
}

async function failed(connection: Connection, recipeId: string, detail: BrowserFailure) {
  await toFennl(connection, `/${encodeURIComponent(recipeId)}/failed`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ detail }),
  });
}

const failure = (kind: "refused" | "gone"): BrowserFailure =>
  kind === "refused" ? "browser_refused" : "browser_gone";

/** The photo the recipe's page shows now, fetched and handed over. */
async function fromPage(connection: Connection, item: SharperPhotoForBrowser): Promise<void> {
  if (!item.pageUrl) return failed(connection, item.recipeId, "browser_gone");
  const got = await page(item.pageUrl);
  if (got.kind === "later") return;
  if (got.kind !== "ok") return failed(connection, item.recipeId, failure(got.kind));
  const res = await toFennl(connection, `/${encodeURIComponent(item.recipeId)}/page`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ html: await got.body.text(), url: item.pageUrl }),
  });
  if (res.status === 404) return;
  if (!res.ok) throw new FennlUnavailable();
  const { photoUrl } = (await res.json()) as { photoUrl: string | null };
  if (!photoUrl) return failed(connection, item.recipeId, "browser_no_photo");
  const found = await photo(photoUrl);
  if (found.kind === "later") return;
  if (found.kind !== "ok") return failed(connection, item.recipeId, failure(found.kind));
  if ((await handOver(connection, item.recipeId, found.body)) === "gone") {
    await failed(connection, item.recipeId, "browser_gone");
  }
}

/**
 * One recipe: the photo first (or the one Fennl found on the page), then the page when the
 * photo's address is gone. A site that doesn't answer is left: Fennl hands it out again later.
 */
export async function sharpenInBrowser(
  connection: Connection,
  item: SharperPhotoForBrowser,
): Promise<void> {
  if (item.start === "page") return fromPage(connection, item);
  const first = item.start === "found" && item.foundUrl ? item.foundUrl : item.photoUrl;
  const got = await photo(first);
  if (got.kind === "later") return;
  if (got.kind === "ok") {
    if ((await handOver(connection, item.recipeId, got.body)) === "done") return;
    if (item.start === "photo") return fromPage(connection, item);
    return failed(connection, item.recipeId, "browser_gone");
  }
  // Fennl's server already read the page and its photo refused: the page has nothing else.
  if (got.kind === "refused" || item.start === "found") {
    return failed(connection, item.recipeId, failure(got.kind));
  }
  return fromPage(connection, item);
}

let running = false;

/** One wake works at most this long; the next wake, a minute later, carries on. */
const WAKE_BUDGET_MS = 4 * 60 * 1000;

/** When each website was last asked, so it's asked at most once a second. */
const lastAsked = new Map<string, number>();

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The website a recipe's first request goes to. */
function firstSite(item: SharperPhotoForBrowser): string {
  if (item.start === "page" && item.pageUrl) return siteOf(item.pageUrl);
  if (item.start === "found" && item.foundUrl) return siteOf(item.foundUrl);
  return siteOf(item.photoUrl);
}

/**
 * Asks Fennl for recipes to fetch and fetches them as fast as the websites allow (owner's wish
 * 2026-12-06): different websites at the same time, one website asked at most once a second,
 * until none are left or this wake's time is up.
 */
export async function fetchSharperPhotos(): Promise<void> {
  if (running) return;
  running = true;
  const until = Date.now() + WAKE_BUDGET_MS;
  try {
    const connection = await savedConnection();
    if (!connection || !(await photosAllowed())) return;
    while (Date.now() < until) {
      const res = await toFennl(connection, "");
      if (!res.ok) return;
      const { items } = (await res.json()) as { items: SharperPhotoForBrowser[] };
      if (items.length === 0) return;
      const queue = [...items];
      const busy = new Set<string>();
      const worker = async () => {
        while (queue.length > 0 && Date.now() < until) {
          const next = nextBySite(queue, firstSite, busy, lastAsked, Date.now());
          if (next.item === null) {
            await pause(next.waitMs);
            continue;
          }
          const item = next.item;
          const site = firstSite(item);
          queue.splice(queue.indexOf(item), 1);
          busy.add(site);
          lastAsked.set(site, Date.now());
          try {
            await sharpenInBrowser(connection, item);
          } finally {
            busy.delete(site);
          }
          // An extension call keeps Chrome from putting the background script to sleep midway.
          await chrome.storage.local.get("connection");
        }
      };
      await Promise.all(Array.from({ length: SHARPER_PHOTO_RULES.browserAtOnce }, worker));
    }
  } catch (error) {
    if (!(error instanceof FennlUnavailable)) throw error;
    // Fennl can't be reached now: the next wake tries again.
  } finally {
    running = false;
  }
}
