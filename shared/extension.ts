import type { Tier } from "./entitlements";
import type { AiImportUsage } from "./limits";
import type { ImportJobSummary } from "./importJobs";

/**
 * The browser extension's connection to an account (phase E5; every browser since U55 part 5), shared by the server, the app's
 * connect page and Settings, and the extension itself (extension/).
 */

export const EXTENSION_RULES = {
  /** A key nobody has used for this many days stops working. */
  unusedDays: 90,
  /** Extensions connected to one account at once. */
  maxLinks: 10,
  /** Every key starts with this, so one is easy to recognise (and to search for if leaked). */
  keyPrefix: "fnx_",
} as const;

/** How the connect page hands the key to the extension's script on that page. */
export const CONNECT_MESSAGE = "fennl-extension-connect";
/** The extension's answer once it has kept the key. */
export const CONNECTED_MESSAGE = "fennl-extension-connected";
/**
 * The connect page's word that connecting is finished, so the extension can ask for what's left:
 * on Premium, bringing photos from any site (extension/background.ts).
 */
export const CONNECT_FINISHED_MESSAGE = "fennl-extension-finished";
/** Where the extension opens Fennl to connect. */
export const CONNECT_PATH = "/connect-extension";

/**
 * Fennl's pages talking to the extension (U55 part 4): the page posts an ask, the extension's
 * script on every Fennl page (extension/page.ts) passes it to the extension and posts the answer
 * back with the same id. Only Fennl's own pages can ask (the script runs on no other site).
 */
export const PAGE_ASK = "fennl-extension-ask";
export const PAGE_ANSWER = "fennl-extension-answer";

/** The newest extension: one older is asked to update itself, then said to be out of date. */
export const EXTENSION_LATEST = "0.6.0";

/**
 * The Import page's address the extension opens for a link right-clicked with "Import to Fennl"
 * (U55 part 5): `/import?link=<address>`, read there as a pasted link is.
 */
export const IMPORT_LINK_PARAM = "link";

/** The browsers Fennl's extension is made for (U55 part 5), or none where it can't be added. */
export type ExtensionBrowser = "chrome" | "edge" | "firefox" | "safari" | "none";

export const BROWSER_NAMES: Record<Exclude<ExtensionBrowser, "none">, string> = {
  chrome: "Chrome",
  edge: "Edge",
  firefox: "Firefox",
  safari: "Safari",
};

/**
 * Where each browser's people add Fennl's button. Filled in as each store listing goes live
 * (after the privacy policy, H2); until then the connect page says it isn't in that store yet.
 * Safari's is the App Store, on a Mac, an iPhone or an iPad.
 */
export const EXTENSION_STORES: Record<Exclude<ExtensionBrowser, "none">, string | null> = {
  chrome: null,
  edge: null,
  firefox: null,
  safari: null,
};

/**
 * Which browser this is, for the store to offer. Phones and tablets: only Safari on an iPhone or
 * iPad (every iPhone browser is Safari underneath, but only Safari runs extensions); Android
 * waits until after the beta. Browsers built on Chrome (Brave, Opera, Vivaldi) use Chrome's.
 * An iPad asking for the computer version says it's a Mac, so `touch` (more than one touch
 * point) tells them apart.
 */
export function extensionBrowser(userAgent: string, touch = false): ExtensionBrowser {
  const ua = userAgent;
  if (/Android/i.test(ua)) return "none";
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch);
  if (apple) return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua) ? "none" : "safari";
  if (/Edg\//.test(ua)) return "edge";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Chrome\/|Chromium\//.test(ua)) return "chrome";
  if (/Safari\//.test(ua) && /Macintosh/.test(ua)) return "safari";
  return "none";
}

export type ExtensionAsk =
  /** How the extension stands: its version, its connection, and whether it may open pages. */
  | { what: "state" }
  /** Check for a newer version now and, if there is one, reload into it. */
  | { what: "update" }
  /** Open a page out of sight, read it as "Import this page" does, and send it to Fennl. */
  | { what: "importLink"; url: string }
  /** Open the extension's own page that asks Chrome to let it open any site. */
  | { what: "allowSites" }
  /** A Google Doc, as a Word file, with the person's own Google sign-in. */
  | { what: "googleDoc"; url: string };

/** The answer to "importLink": the drafts made, or why not. */
export type ExtensionLinkAnswer =
  | { jobs: ImportJobSummary[] }
  /** "not_a_page", "fennl_page", "permission", "not_connected", "unreadable", or Fennl's own
   * answer to the page (an ImportWebError, "offline", "failed"). */
  | { problem: string };

/** The answer to "state". */
export interface ExtensionState {
  version: string;
  connection: "connected" | "not_connected" | "password_change_required" | "offline";
  /** The account it's connected to, when connected. */
  email: string | null;
  /** Allowed to open any site (the all-sites permission asked for photos, phase E6). */
  anySite: boolean;
  /**
   * Fennl may connect it by itself (U55 part 5): false once the person pressed Disconnect in the
   * extension, until they connect it again. Missing from extensions before 0.6.0.
   */
  autoConnect?: boolean;
  /**
   * Pinned beside the address bar (U60): from the browser's own answer where it gives one
   * (Chrome and Edge); missing where it doesn't, and from extensions before 0.7.0.
   */
  pinned?: boolean;
}

/** The answer to "update": Chrome's own answer to checking for an update. */
export interface ExtensionUpdate {
  status: "update_available" | "no_update" | "throttled" | "unavailable";
}

/**
 * What Fennl's button does with a page that would use one of the month's AI imports (U55 part 5,
 * owner's choices 2026-12-09): ask first (the start), always read it, or never. Kept with the
 * account (`user.extension_ai`; null is "ask").
 */
export const EXTENSION_AI_CHOICES = ["ask", "always", "never"] as const;
export type ExtensionAi = (typeof EXTENSION_AI_CHOICES)[number];

export function isExtensionAi(value: unknown): value is ExtensionAi {
  return (EXTENSION_AI_CHOICES as readonly unknown[]).includes(value);
}

/**
 * The page a browser opens when Fennl's button is removed (U60, owner's choice 2026-12-13): it notes
 * the removal on that browser, so the Import page can say "removed" rather than "disabled". Chrome,
 * Edge and Firefox open it (`runtime.setUninstallURL`); Safari ignores it (MDN, checked
 * 2026-12-13). Buttons from this version on set it.
 */
export const EXTENSION_REMOVED_PATH = "/extension-removed";
export const EXTENSION_REMOVED_SINCE = "0.7.2";

/** Whether version `a` is older than `b` ("0.4.1" < "0.5.0"). */
export function olderVersion(a: string, b: string): boolean {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x < y;
  }
  return false;
}

/** A connected extension, as Settings lists it. */
export interface ExtensionLinkSummary {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string;
}

/** POST /api/extension/links: the new key, shown once and handed to the extension. */
export interface ExtensionLinkCreated {
  id: string;
  key: string;
}

/** GET /api/extension/me: who the extension is connected to, and what it may import. */
export interface ExtensionMe {
  name: string;
  email: string;
  tier: Tier;
  /** Pages with recipe data (import_structured_enabled). Off: "Premium required". */
  importPages: boolean;
  /** Pages and photos read by the AI (import_ai_enabled, phase E8). */
  importWithAi: boolean;
  /** The page's photos are kept (images_enabled). */
  photos: boolean;
  /**
   * This month's AI imports (U55 part 5), so the button can say what a page without recipe data
   * would use before reading it. Missing from servers before 0.6.1's.
   */
  aiImports?: AiImportUsage;
  /** What to do with a page that needs an AI import (U55 part 5). Missing before 0.6.2's. */
  aiPages?: ExtensionAi;
}

export function isExtensionKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith(EXTENSION_RULES.keyPrefix) &&
    /^[A-Za-z0-9_-]{40,100}$/.test(value)
  );
}
