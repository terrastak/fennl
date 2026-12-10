import type { Context, Next } from "hono";
import { passedAccess } from "../admin/access";
import { accessContext } from "../admin/requireAdmin";
import { ASK_RESULTS, type AskResult } from "../../shared/inviteRequests";
import { database } from "../db/client";
import { readSetting } from "../settings/settings";
import { confirmRoute, inviteRequestRoute, isConfirmToken } from "./inviteRequests";

/**
 * Fennl's front page (U57, spec.md): Home and Join the beta, built as plain pages (site/) and
 * served here.
 *  - Production: on SITE_HOSTNAME (fennl.app), with "www." before it redirecting there. The app's
 *    own address never shows the front page.
 *  - Previews and local development (no SITE_HOSTNAME): under /site on the app's address.
 *
 * Not public until Fennl is live (owner's requirement 2026-12-10): unless SITE_PUBLIC is "true",
 * only people Cloudflare Access let in see it (SITE_ACCESS_AUD, the front page's own Access
 * application; under /site, the preview's Access, or localhost locally), everyone else gets
 * "Not found", and every answer tells search engines not to list it.
 *
 * The pages' links to the app (Sign in, an invite code's Continue, Privacy, Terms) are written
 * as the app's paths and pointed at the app's address here (`data-app`), and links between the
 * front page's own pages at its address (`data-site`), so no address is written into the pages.
 */

type SiteContext = Context<{ Bindings: Env }>;

/** The front page's own pages, by their path on its address. */
const PAGES: Record<string, string> = {
  "/": "/site/",
  "/join": "/site/join",
};

/** Where the front page is under the app's address in previews and locally. */
export const SITE_PREFIX = "/site";

export function isPublic(env: Env): boolean {
  return env.SITE_PUBLIC === "true";
}

/** The front page's own address (production), and "www." before it. */
export function onSiteHost(env: Env, url: URL): boolean {
  return Boolean(env.SITE_HOSTNAME) && url.hostname === env.SITE_HOSTNAME;
}

export function onSiteWww(env: Env, url: URL): boolean {
  return Boolean(env.SITE_HOSTNAME) && url.hostname === `www.${env.SITE_HOSTNAME}`;
}

/** /site and everything under it: the front page in previews and locally. */
export function isSitePath(pathname: string): boolean {
  return pathname === SITE_PREFIX || pathname.startsWith(`${SITE_PREFIX}/`);
}

/**
 * The built page to serve for a path, or null. On the front page's address the paths are its
 * own ("/", "/join"); under /site they follow it ("/site", "/site/join").
 */
export function sitePage(pathname: string, onHost: boolean): string | null {
  const path = onHost
    ? pathname
    : pathname === SITE_PREFIX
      ? "/"
      : pathname.slice(SITE_PREFIX.length);
  const trimmed = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return PAGES[trimmed] ?? null;
}

/** The built files a page loads: its styles, script, fonts and icons. */
function isSiteFile(pathname: string): boolean {
  return /^\/(?:assets|fonts|icons)\/[^/]+$/.test(pathname);
}

const HIDDEN_HEADERS = { "x-robots-tag": "noindex, nofollow" };

function notFound(env: Env): Response {
  return new Response("Not found", {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      ...(isPublic(env) ? {} : HIDDEN_HEADERS),
    },
  });
}

function robots(env: Env): Response {
  const body = isPublic(env) ? "User-agent: *\nAllow: /\n" : "User-agent: *\nDisallow: /\n";
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      ...(isPublic(env) ? {} : HIDDEN_HEADERS),
    },
  });
}

/** True when this person may see the front page now. */
async function mayView(c: SiteContext, onHost: boolean): Promise<boolean> {
  if (isPublic(c.env)) return true;
  // On its own address, only its own Access application's tokens: never the admin area's. With
  // no tags set, it's closed (except to localhost while developing).
  if (onHost) {
    return passedAccess(c.req.raw, c.env, accessContext(c), c.env.SITE_ACCESS_AUD ?? "");
  }
  // Under /site: the preview Worker's own Access, or localhost while developing.
  return passedAccess(c.req.raw, c.env, accessContext(c));
}

/** The app's address, for the pages' links to it. */
function appOrigin(env: Env, url: URL, onHost: boolean): string {
  return onHost && env.APP_HOSTNAME ? `https://${env.APP_HOSTNAME}` : url.origin;
}

/** A built page with its links pointed at the right addresses. */
async function servePage(c: SiteContext, page: string, onHost: boolean): Promise<Response> {
  const url = new URL(c.req.url);
  const built = await c.env.ASSETS.fetch(new Request(new URL(page, url)));
  if (!built.ok) return notFound(c.env);
  const app = appOrigin(c.env, url, onHost);
  const site = onHost ? "" : SITE_PREFIX;
  // ?asked=… after Ask for an invite was sent without the page's script (U57).
  const asked = url.searchParams.get("asked");
  // The confirm link (?confirm=…) shows its button; ?confirmed=… how pressing it came out.
  const confirm = url.searchParams.get("confirm");
  const confirmed = url.searchParams.get("confirmed");
  const confirmState = isConfirmToken(confirm)
    ? "ready"
    : confirmed === "yes" || confirmed === "expired"
      ? confirmed
      : confirm !== null
        ? "expired"
        : null;
  const siteKey = c.env.TURNSTILE_SITE_KEY?.trim();
  // Join the beta while an admin has stopped taking requests: the box says so from the start,
  // in place of the form (owner's choice 2026-12-10). Only Join the beta has the box.
  const paused =
    page === PAGES["/join"] && !(await readSetting(database(c.env.DB), "invite_requests_open"));
  const rewritten = new HTMLRewriter()
    .on("[data-app]", {
      element(el) {
        const path = el.getAttribute("data-app") ?? "/";
        el.setAttribute(el.tagName === "form" ? "action" : "href", `${app}${path}`);
      },
    })
    .on("[data-site]", {
      element(el) {
        const path = el.getAttribute("data-site") ?? "/";
        const target = site ? (path === "/" ? site : `${site}${path}`) : path;
        el.setAttribute(el.tagName === "form" ? "action" : "href", target);
      },
    })
    .on("[data-ask]", {
      element(el) {
        if (asked && ASK_RESULTS.includes(asked as AskResult)) el.setAttribute("data-state", asked);
        // Cloudflare's check (worker/site/turnstile.ts): the page's script loads the widget only
        // when there's a key. Without one the form works as before.
        if (siteKey) el.setAttribute("data-turnstile", siteKey);
        if (paused) el.setAttribute("data-paused", "");
      },
    })
    .on("[data-confirm-host]", {
      element(el) {
        if (confirmState) el.setAttribute("data-confirm", confirmState);
      },
    })
    .on("[data-confirm-token]", {
      element(el) {
        if (confirmState === "ready") el.setAttribute("value", confirm ?? "");
      },
    })
    .transform(built);
  const headers = new Headers(rewritten.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  // Short, so a change to the pages shows soon; private while only Access lets people in.
  headers.set("cache-control", isPublic(c.env) ? "public, max-age=300" : "private, no-store");
  if (!isPublic(c.env)) headers.set("x-robots-tag", HIDDEN_HEADERS["x-robots-tag"]);
  return new Response(rewritten.body, { status: 200, headers });
}

/**
 * Runs first for every request (worker/index.ts). Answers everything on the front page's address
 * (the app's pages and APIs never answer there), and /site in previews and locally; otherwise
 * hands the request on.
 */
export async function siteMiddleware(c: SiteContext, next: Next) {
  const url = new URL(c.req.url);
  const path = url.pathname;

  if (onSiteWww(c.env, url)) {
    return c.redirect(`https://${c.env.SITE_HOSTNAME}${path}${url.search}`, 301);
  }

  const onHost = onSiteHost(c.env, url);
  if (!onHost) {
    if (!isSitePath(path)) return next();
    // In production the front page is only on its own address.
    if (c.env.SITE_HOSTNAME) return notFound(c.env);
  }

  if (onHost && path === "/robots.txt") return robots(c.env);
  if (!(await mayView(c, onHost))) return notFound(c.env);

  const apiPath = onHost ? path : path.slice(SITE_PREFIX.length);
  if (apiPath === "/api/invite-requests") return inviteRequestRoute(c, onHost);
  if (apiPath === "/api/invite-requests/confirm") return confirmRoute(c, onHost);
  if (c.req.method === "GET" || c.req.method === "HEAD") {
    const page = sitePage(path, onHost);
    if (page) return servePage(c, page, onHost);
    if (onHost && isSiteFile(path)) {
      const file = await c.env.ASSETS.fetch(c.req.raw);
      if (isPublic(c.env)) return file;
      const headers = new Headers(file.headers);
      headers.set("x-robots-tag", HIDDEN_HEADERS["x-robots-tag"]);
      return new Response(file.body, { status: file.status, headers });
    }
  }
  return notFound(c.env);
}
