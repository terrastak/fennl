import { PAGE_ANSWER, PAGE_ASK } from "../shared/extension";

// Runs on every Fennl page (manifest.json, content_scripts; U55 part 4): marks the page as having
// the extension (with its version), and passes the page's asks to the extension's background
// script (extension/background.ts), posting each answer back to the page with the ask's id. Only
// asks from the page itself, on Fennl's own address, are passed on.

document.documentElement.dataset.fennlExtension = chrome.runtime.getManifest().version;

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const data = event.data as { type?: unknown; id?: unknown; ask?: unknown } | null;
  if (data?.type !== PAGE_ASK || typeof data.id !== "string") return;
  const id = data.id;
  chrome.runtime
    .sendMessage({ type: PAGE_ASK, ask: data.ask })
    .then((answer) => {
      window.postMessage({ type: PAGE_ANSWER, id, answer }, window.location.origin);
    })
    .catch(() => {
      window.postMessage({ type: PAGE_ANSWER, id, answer: null }, window.location.origin);
    });
});
