import {
  CONNECTED_MESSAGE,
  CONNECT_FINISHED_MESSAGE,
  CONNECT_MESSAGE,
  PAGE_ANSWER,
  PAGE_ASK,
  isExtensionKey,
} from "../shared/extension";
import { saveConnection, savedConnection } from "./connection";

// Runs on every Fennl page (manifest.json, content_scripts; U55 part 4): marks the page as having
// the extension (with its version), and passes the page's asks to the extension's background
// script (extension/background.ts), posting each answer back to the page with the ask's id. Only
// messages from the page itself, on Fennl's own address, are taken.
//
// It also takes the key when Fennl connects the extension (phase E5; on any page since U55 part
// 5, when Fennl connects it by itself): kept in the extension's storage, and the page told, along
// with the connection it replaces (which the page then removes). Once connecting is finished, the
// background script may move the tab on to one more step (extension/background.ts).

// Run once a page: the background script also runs this in Fennl's tabs already open when it
// starts (U60), so a page loaded since doesn't get it twice.
const ran = (globalThis as { fennlPageRan?: boolean }).fennlPageRan === true;
(globalThis as { fennlPageRan?: boolean }).fennlPageRan = true;

if (!ran) document.documentElement.dataset.fennlExtension = chrome.runtime.getManifest().version;

/**
 * Whether this copy of the script still belongs to a running button. Once the button is switched
 * off, updated or reloaded, a copy left in an open tab is cut off from it: every call to the
 * extension then throws "Extension context invalidated" (Chrome shows it as the button's error).
 * Such a copy stops listening and stays quiet; the newer copy, if the button is back, answers.
 */
function alive(): boolean {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

/** Sends to the background script, or undefined when this copy is cut off (or it fails). */
function send(message: unknown): Promise<unknown> | undefined {
  try {
    return chrome.runtime.sendMessage(message);
  } catch {
    return undefined;
  }
}

function onMessage(event: MessageEvent<unknown>) {
  if (event.source !== window || event.origin !== window.location.origin) return;
  if (!alive()) {
    window.removeEventListener("message", onMessage);
    return;
  }
  const data = event.data as {
    type?: unknown;
    id?: unknown;
    ask?: unknown;
    key?: unknown;
    linkId?: unknown;
  } | null;
  if (data?.type === CONNECT_MESSAGE) {
    if (isExtensionKey(data.key) && typeof data.linkId === "string") {
      keep({ key: data.key, linkId: data.linkId }).catch(() => undefined);
    }
    return;
  }
  if (data?.type === CONNECT_FINISHED_MESSAGE) {
    send({ type: CONNECT_FINISHED_MESSAGE })?.catch(() => undefined);
    return;
  }
  if (data?.type !== PAGE_ASK || typeof data.id !== "string") return;
  const id = data.id;
  const asked = send({ type: PAGE_ASK, ask: data.ask });
  // Cut off between the check and the call: no answer, and the page's ask times out.
  if (!asked) return;
  asked
    .then((answer) => {
      window.postMessage({ type: PAGE_ANSWER, id, answer }, window.location.origin);
    })
    .catch(() => {
      window.postMessage({ type: PAGE_ANSWER, id, answer: null }, window.location.origin);
    });
}

if (!ran) window.addEventListener("message", onMessage);

async function keep(connection: { key: string; linkId: string }) {
  const previous = await savedConnection();
  await saveConnection(connection);
  window.postMessage(
    {
      type: CONNECTED_MESSAGE,
      replaced: previous && previous.linkId !== connection.linkId ? previous.linkId : null,
    },
    window.location.origin,
  );
}
