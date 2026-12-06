import { fetchableImageUrl } from "../../shared/importJobs";

// Fetching from other websites, for photos and pages a person saved (E4's draft photos, U44's
// sharper photos). Every address, and every redirect, must be a named host on the public web and
// never Fennl's own (fetchableImageUrl). Fennl never pretends to be a browser: when it says who it
// is, it says it's Fennl (owner's choice 2026-12-05).

/** Redirects followed. */
const MAX_REDIRECTS = 3;
/** How long a site gets to answer. */
const TIMEOUT_MS = 15_000;

/** What Fennl says it is when fetching a photo or page for a saved recipe (U44). */
export const FENNL_AGENT = "Mozilla/5.0 (compatible; Fennl/1.0; a recipe someone saved)";

export const IMAGE_ACCEPT = "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8";
export const PAGE_ACCEPT = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5";

/** The hosts Fennl is served from, which it never fetches from. */
export function ownHostsOf(requestUrl: string, env: Partial<Env>): string[] {
  return [new URL(requestUrl).hostname, env.APP_HOSTNAME ?? "", env.ADMIN_HOSTNAME ?? ""].map(
    (host) => host.toLowerCase(),
  );
}

/**
 * Fetches `start`, following a few redirects, each checked like the first. Null when a redirect
 * leads somewhere Fennl doesn't fetch from, or there are too many. Throws when the site can't be
 * reached (no such host, refused connection, too slow).
 */
export async function fetchFromWeb(
  start: URL,
  ownHosts: string[],
  options: { accept: string; userAgent?: string },
): Promise<Response | null> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(url, {
      redirect: "manual",
      headers: {
        accept: options.accept,
        ...(options.userAgent ? { "user-agent": options.userAgent } : {}),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status < 300 || response.status >= 400) return response;
    const next = fetchableImageUrl(
      new URL(response.headers.get("location") ?? "", url).toString(),
      ownHosts,
    );
    await response.body?.cancel();
    if (!next) return null;
    url = next;
  }
  return null;
}
