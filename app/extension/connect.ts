import { CONNECTED_MESSAGE, CONNECT_MESSAGE } from "../../shared/extension";
import { createExtensionLink, removeExtensionLink, type ConnectResult } from "./api";

// Connecting the extension in this browser to the signed-in account (phase E5): the server makes
// a key, and this page hands it to the extension's script on Fennl's pages (extension/page.ts),
// which keeps it. A key the extension doesn't pick up is taken back at once. Used by the connect
// page and, since U55 part 5, by Fennl connecting it by itself (useExtension.ts).

/** How long to wait for the extension to say it kept the key. */
const ANSWER_MS = 5000;

/** Hands the key to the extension; resolves with the connection it replaced, or false. */
function handOver(key: string, linkId: string): Promise<string | null | false> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      window.removeEventListener("message", onMessage);
      resolve(false);
    }, ANSWER_MS);
    function onMessage(event: MessageEvent<unknown>) {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data as { type?: unknown; replaced?: unknown } | null;
      if (data?.type !== CONNECTED_MESSAGE) return;
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(typeof data.replaced === "string" ? data.replaced : null);
    }
    window.addEventListener("message", onMessage);
    window.postMessage({ type: CONNECT_MESSAGE, key, linkId }, window.location.origin);
  });
}

export type ConnectOutcome =
  | { ok: true }
  | { ok: false; problem: Extract<ConnectResult, { ok: false }>["problem"] | "no_answer" };

export async function connectExtension(): Promise<ConnectOutcome> {
  const created = await createExtensionLink();
  if (!created.ok) return created;
  const replaced = await handOver(created.key, created.id);
  if (replaced === false) {
    // Nothing kept the key: take it back, so no unused key is left on the account.
    await removeExtensionLink(created.id);
    return { ok: false, problem: "no_answer" };
  }
  // The extension was connected before: its old key is no longer needed.
  if (replaced) await removeExtensionLink(replaced);
  return { ok: true };
}
