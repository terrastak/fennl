import {
  CONNECT_FINISHED_MESSAGE,
  CONNECT_PATH,
  EXTENSION_REMOVED_PATH,
  IMPORT_LINK_PARAM,
  PAGE_ASK,
  type ExtensionLinkAnswer,
  type ExtensionState,
  type ExtensionUpdate,
} from "../shared/extension";
import { FINISH_IMPORT, bringPhotos, photosAllowed, reviewPath, type SentJob } from "./capture";
import { ORIGIN, mayConnectByItself, savedConnection, whoAmI } from "./connection";
import { fetchGoogleDoc, type GoogleDocAnswer } from "./googleDocs";
import { importLink } from "./links";
import { fetchSharperPhotos } from "./sharperPhotos";

// The extension's background script, with these jobs:
// - Once installed, opening Fennl's connect page, which connects it by itself when the person is
//   signed in (U55 part 5), or once they sign in.
// - "Import to Fennl" on a link's right-click menu (U55 part 5): opens Fennl's Import page with
//   the link, read there as a pasted link is.
// - Once Fennl's connect page says connecting is finished (passed on by extension/page.ts), and
//   the plan keeps photos but the extension can't yet bring them from any site, that tab moves on
//   to the extension's own "one more step" page (setup.html). Chrome only asks for a permission
//   from the extension's own pages, after a click there (phase E6).
// - Every minute while Chrome is open, sharper photos for recipes imported from Paprika that
//   a site refused Fennl's server (U44 part 2, extension/sharperPhotos.ts).
// - Answering Fennl's pages (U55 part 4, extension/page.ts): how the extension stands, updating
//   itself when Fennl says a newer version exists, and reading links (extension/links.ts).

/** The timer that wakes the extension for sharper photos. */
const SHARPER_ALARM = "sharper-photos";

/**
 * How often it wakes (Chrome allows every 30 seconds at most). Each wake works until nothing is
 * left, so this is only how soon newly imported recipes are started on.
 */
const SHARPER_EVERY_MINUTES = 1;

/** The tests' build: a test can have it look for sharper photos now. */
export const TEST_FETCH_SHARPER_PHOTOS = "testFetchSharperPhotos";

async function keepSharperAlarm() {
  if (await chrome.alarms.get(SHARPER_ALARM)) return;
  await chrome.alarms.create(SHARPER_ALARM, {
    delayInMinutes: 1,
    periodInMinutes: SHARPER_EVERY_MINUTES,
  });
}

/** The right-click menu's item on links. */
const IMPORT_LINK_MENU = "import-link";

function addMenu() {
  // Made afresh each install or update (making one twice is an error).
  void chrome.contextMenus
    ?.removeAll()
    .then(() =>
      chrome.contextMenus.create({
        id: IMPORT_LINK_MENU,
        title: "Import to Fennl",
        contexts: ["link"],
      }),
    )
    .catch(() => undefined);
}

chrome.contextMenus?.onClicked.addListener((info) => {
  if (info.menuItemId !== IMPORT_LINK_MENU || !info.linkUrl) return;
  const url = `${ORIGIN}/import?${IMPORT_LINK_PARAM}=${encodeURIComponent(info.linkUrl)}`;
  void chrome.tabs.create({ url });
});

// Chrome's own advice: check for the timer each time the background script starts.
void keepSharperAlarm();
void joinOpenFennlTabs();

/**
 * Fennl's tabs already open when this starts (it was just added, updated, or turned back on):
 * Chrome runs page.js only as a page loads, so it's run in them now, and the page sees the button
 * without being reloaded (the set-up card ticks its step off, U60). page.ts runs once a page.
 */
async function joinOpenFennlTabs() {
  if (__FENNL_TEST__) return;
  try {
    const tabs = await chrome.tabs.query({ url: `${ORIGIN}/*` });
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      await chrome.scripting
        .executeScript({ target: { tabId: tab.id }, files: ["page.js"] })
        .catch(() => undefined);
    }
  } catch {
    // No tabs to join, or not allowed: the next page Fennl opens has it.
  }
}
// Removed: the browser opens Fennl's page saying so, which notes it on this browser so the Import
// page says "removed", not "disabled" (U60). Safari ignores it.
void Promise.resolve(chrome.runtime.setUninstallURL?.(`${ORIGIN}${EXTENSION_REMOVED_PATH}`)).catch(
  () => undefined,
);
chrome.runtime.onInstalled.addListener((details) => {
  void keepSharperAlarm();
  addMenu();
  // Just installed: back to Fennl's Import page, where the set-up card carries on (U60) and Fennl
  // connects it by itself (the tests load it themselves and connect it as each test needs).
  if (details.reason === "install" && !__FENNL_TEST__) {
    void chrome.tabs.create({ url: `${ORIGIN}/import?setup` });
  }
});
chrome.runtime.onStartup.addListener(() => void keepSharperAlarm());
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SHARPER_ALARM) void fetchSharperPhotos();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const type = (message as { type?: unknown } | null)?.type;
  // Fennl's own pages asking (extension/page.ts, U55 part 4).
  if (type === PAGE_ASK) {
    if (!sender.url || new URL(sender.url).origin !== ORIGIN) return;
    void answerPage((message as { ask?: unknown }).ask).then(sendResponse, () =>
      sendResponse(null),
    );
    return true;
  }
  // The panel's import, finished here so closing the panel can't cut the photos off (U61).
  if (type === FINISH_IMPORT) {
    if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return;
    const jobs = (message as { jobs?: unknown }).jobs;
    if (!Array.isArray(jobs)) return;
    void finishImport(jobs as SentJob[]).then(
      () => sendResponse(true),
      () => sendResponse(false),
    );
    return true;
  }
  if (__FENNL_TEST__ && type === TEST_FETCH_SHARPER_PHOTOS) {
    void fetchSharperPhotos();
    return;
  }
  if (type !== CONNECT_FINISHED_MESSAGE) return;
  const tabId = sender.tab?.id;
  if (tabId === undefined || !sender.url) return;
  const from = new URL(sender.url);
  // Only the connect page moves on (Fennl connecting it by itself elsewhere never does).
  if (from.origin !== ORIGIN || from.pathname !== CONNECT_PATH) return;
  void askForPhotos(tabId);
});

/** Adds the photos the person's browser can have, then opens the recipe in Fennl. */
async function finishImport(jobs: SentJob[]) {
  const connection = await savedConnection();
  if (connection) await bringPhotos(connection, jobs);
  await chrome.tabs.create({ url: `${ORIGIN}${reviewPath(jobs)}` });
}

async function askForPhotos(tabId: number) {
  const connection = await savedConnection();
  if (!connection) return;
  const result = await whoAmI(connection);
  if (result.status !== "connected" || !result.me.importPages || !result.me.photos) return;
  if (await photosAllowed()) return;
  await chrome.tabs.update(tabId, { url: chrome.runtime.getURL("setup.html") });
}

/** Pinned beside the address bar, where the browser says (U60); undefined where it doesn't. */
async function isPinned(): Promise<boolean | undefined> {
  try {
    const settings = await chrome.action?.getUserSettings?.();
    return typeof settings?.isOnToolbar === "boolean" ? settings.isOnToolbar : undefined;
  } catch {
    return undefined;
  }
}

/** An ask from one of Fennl's pages (U55 part 4); null for one it doesn't know. */
async function answerPage(
  ask: unknown,
): Promise<
  ExtensionState | ExtensionUpdate | ExtensionLinkAnswer | GoogleDocAnswer | { opened: true } | null
> {
  const what = (ask as { what?: unknown } | null)?.what;
  if (what === "importLink") {
    const url = (ask as { url?: unknown }).url;
    return typeof url === "string" ? importLink(url) : { problem: "not_a_page" };
  }
  if (what === "googleDoc") {
    const url = (ask as { url?: unknown }).url;
    return typeof url === "string" ? fetchGoogleDoc(url) : { problem: "not_a_doc" };
  }
  if (what === "allowSites") {
    await chrome.tabs.create({ url: chrome.runtime.getURL("setup.html?for=links") });
    return { opened: true };
  }
  if (what === "state") {
    const version = chrome.runtime.getManifest().version;
    const anySite = await photosAllowed();
    const autoConnect = await mayConnectByItself();
    const pinnedNow = await isPinned();
    const pinned = pinnedNow === undefined ? {} : { pinned: pinnedNow };
    const connection = await savedConnection();
    if (!connection) {
      return { version, connection: "not_connected", email: null, anySite, autoConnect, ...pinned };
    }
    const result = await whoAmI(connection);
    return {
      version,
      connection: result.status,
      email: result.status === "connected" ? result.me.email : null,
      anySite,
      autoConnect,
      ...pinned,
    };
  }
  if (what === "update") {
    // Loaded by hand ("Load unpacked"), Chrome never updates it: it says so.
    let status: ExtensionUpdate["status"];
    try {
      status = (await chrome.runtime.requestUpdateCheck()).status;
    } catch {
      status = "unavailable";
    }
    // Answered first, then restarted into the newer version.
    if (status === "update_available") setTimeout(() => chrome.runtime.reload(), 500);
    return { status };
  }
  return null;
}
