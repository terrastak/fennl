import type { ExtensionLinkAnswer } from "../shared/extension";
import { bringPhotos, pageAsShown, photosAllowed, sendPage, type CapturedPage } from "./capture";
import { ORIGIN, savedConnection } from "./connection";

// A link pasted or dropped on Fennl's Import page (U55 part 4, owner's choice 2026-12-08): the
// extension opens the page in a tab in the background, reads it as "Import this page" does (as
// the person's browser shows it, signed in), closes the tab and sends the page to Fennl, then
// brings its photos. Fennl's server still never fetches pages. Opening a tab the person didn't
// click needs the all-sites permission (the one asked for photos, phase E6).

/** How long a page may take to load before Fennl gives up on it. */
const LOAD_MS = 30_000;
/** After it loads, a moment for its scripts to draw the recipe (many add its data late). */
const SETTLE_MS = 1_500;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits for a tab to finish loading; false when it takes too long. */
function loaded(tabId: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(false), LOAD_MS);
    const listen = (id: number, change: { status?: string }) => {
      if (id === tabId && change.status === "complete") finish(true);
    };
    function finish(ok: boolean) {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listen);
      resolve(ok);
    }
    chrome.tabs.onUpdated.addListener(listen);
    // Already loaded before the listener started.
    void chrome.tabs
      .get(tabId)
      .then((tab) => {
        if (tab.status === "complete") finish(true);
      })
      .catch(() => finish(false));
  });
}

export async function importLink(url: string): Promise<ExtensionLinkAnswer> {
  let address: URL;
  try {
    address = new URL(url);
  } catch {
    return { problem: "not_a_page" };
  }
  if (address.protocol !== "https:" && address.protocol !== "http:") {
    return { problem: "not_a_page" };
  }
  if (address.origin === ORIGIN) return { problem: "fennl_page" };
  if (!(await photosAllowed())) return { problem: "permission" };
  const connection = await savedConnection();
  if (!connection) return { problem: "not_connected" };

  const tab = await chrome.tabs.create({ url: address.href, active: false });
  if (tab.id === undefined) return { problem: "unreadable" };
  let page: CapturedPage | undefined;
  try {
    if (!(await loaded(tab.id))) return { problem: "unreadable" };
    await wait(SETTLE_MS);
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: pageAsShown,
    });
    page = result?.result;
  } catch {
    return { problem: "unreadable" };
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => undefined);
  }
  if (!page) return { problem: "unreadable" };
  const sent = await sendPage(connection, page);
  if (!sent.ok) return { problem: sent.problem };
  if (sent.jobs.some((job) => job.photos.length > 0)) await bringPhotos(connection, sent.jobs);
  return {
    jobs: sent.jobs.map((job) => ({
      id: job.id,
      title: job.title,
      url: job.url,
      createdAt: job.createdAt,
    })),
  };
}
