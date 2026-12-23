import { useEffect, useState, useSyncExternalStore } from "react";
import {
  EXTENSION_LATEST,
  PAGE_ANSWER,
  PAGE_ASK,
  olderVersion,
  type ExtensionAsk,
  type ExtensionState,
  type ExtensionUpdate,
} from "../../shared/extension";
import { useSession } from "../auth/client";
import { connectExtension } from "./connect";

// What Fennl knows of the browser extension in this browser (U55 part 4): whether it's here
// (its script on every Fennl page marks the page with its version, extension/page.ts), and,
// asked through that script, how it stands. One older than the newest is asked to update itself
// first. Said on the Import page only when something needs fixing (the "From a website" card).

export type ExtensionStatus =
  /** Not in this browser. */
  | { kind: "none" }
  /** Here, and asked; no answer yet. */
  | { kind: "checking" }
  /** Here, connected to this account, up to date (or just updated itself). */
  | { kind: "ready"; state: ExtensionState }
  | { kind: "not_connected" }
  | { kind: "other_account"; email: string }
  | { kind: "password_change_required" }
  | { kind: "out_of_date"; version: string }
  /** Here, but it couldn't reach Fennl (offline), or didn't answer. */
  | { kind: "unreachable" };

/** The version the extension marked the page with, or null when it isn't in this browser. */
export const extensionVersion = (): string | null =>
  document.documentElement.dataset.fennlExtension ?? null;

let asks = 0;

/** Asks the extension, through its script on this page; null when it doesn't answer in time. */
export function askExtension(ask: ExtensionAsk, timeoutMs = 10_000): Promise<unknown> {
  const id = `ask-${++asks}-${Date.now()}`;
  return new Promise((resolve) => {
    const done = (answer: unknown) => {
      window.removeEventListener("message", listen);
      clearTimeout(timer);
      resolve(answer);
    };
    const listen = (event: MessageEvent<unknown>) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data as { type?: unknown; id?: unknown; answer?: unknown } | null;
      if (data?.type === PAGE_ANSWER && data.id === id) done(data.answer ?? null);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    window.addEventListener("message", listen);
    window.postMessage({ type: PAGE_ASK, id, ask }, window.location.origin);
  });
}

/** How the extension stands, from its answer, for the signed-in address. */
export function statusOf(state: ExtensionState | null, myEmail: string | null): ExtensionStatus {
  if (!state) return { kind: "unreachable" };
  if (olderVersion(state.version, EXTENSION_LATEST)) {
    return { kind: "out_of_date", version: state.version };
  }
  if (state.connection === "not_connected") return { kind: "not_connected" };
  if (state.connection === "password_change_required") return { kind: "password_change_required" };
  if (state.connection === "offline") return { kind: "unreachable" };
  if (state.email && myEmail && state.email.toLowerCase() !== myEmail.toLowerCase()) {
    return { kind: "other_account", email: state.email };
  }
  return { kind: "ready", state };
}

const isState = (value: unknown): value is ExtensionState =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as ExtensionState).version === "string" &&
  typeof (value as ExtensionState).connection === "string";

/** Fennl connects the extension by itself at most once a page load (U55 part 5). */
let connectedByItself = false;

/**
 * Asks once; an out-of-date extension is asked to update itself first. One not connected is
 * connected by itself (U55 part 5, owner's choice 2026-12-09), unless the person disconnected it
 * from its button; one connected to another account is left for the person.
 */
async function checkExtension(myEmail: string | null): Promise<ExtensionStatus> {
  const answer = await askExtension({ what: "state" });
  const state = isState(answer) ? answer : null;
  const status = statusOf(state, myEmail);
  if (status.kind === "not_connected" && state?.autoConnect && !connectedByItself) {
    connectedByItself = true;
    if ((await connectExtension()).ok) return checkExtension(myEmail);
  }
  if (status.kind !== "out_of_date") return status;
  const update = (await askExtension({ what: "update" })) as ExtensionUpdate | null;
  // It restarts into the newer version: its script on this page stops answering, and the next
  // page Fennl opens has the new one. Nothing needs the person.
  if (update?.status === "update_available" && state) return { kind: "ready", state };
  return status;
}

/**
 * After the person changed their password here (U72), which stops every extension's key: this
 * browser's is connected again at once. One they disconnected stays so, as in checkExtension.
 */
export async function reconnectExtension(myEmail: string): Promise<void> {
  if (!extensionVersion()) return;
  connectedByItself = false;
  keepStatus(await checkExtension(myEmail));
}

/**
 * The last answer, kept on this device, so a page shows what it last knew from its first drawing
 * and nothing appears late (pages don't jump).
 */
const KEPT = "fennl:extension-status";

function keptStatus(): ExtensionStatus | null {
  try {
    const raw = localStorage.getItem(KEPT);
    return raw ? (JSON.parse(raw) as ExtensionStatus) : null;
  } catch {
    return null;
  }
}

function keepStatus(status: ExtensionStatus) {
  try {
    localStorage.setItem(KEPT, JSON.stringify(status));
  } catch {
    // Storage refused (a private window): the page asks afresh next time.
  }
}

/** What the page knows of the button as it opens: the last answer kept on this device. */
export function openingStatus(): ExtensionStatus {
  return extensionVersion() ? (keptStatus() ?? { kind: "checking" }) : { kind: "none" };
}

/**
 * The extension's status in this browser, kept current while the page is open. With `watch`
 * (the set-up card while a step is waiting, U60) it's asked again every 2 seconds, so a step done
 * in the browser (pinning it, allowing every site, connecting) ticks itself off.
 */
export function useExtension(watch = false): ExtensionStatus {
  const myEmail = useSession().data?.user.email ?? null;
  const present = useExtensionPresent();
  const [status, setStatus] = useState<ExtensionStatus>(() =>
    extensionVersion() ? (keptStatus() ?? { kind: "checking" }) : { kind: "none" },
  );
  // Turned back on (or added) while the page is open: the button joins the page (U60).
  if (present && status.kind === "none") setStatus({ kind: "checking" });
  useEffect(() => {
    if (!present || !myEmail) return;
    let live = true;
    const check = () =>
      void checkExtension(myEmail).then((next) => {
        if (!live) return;
        setStatus((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
        keepStatus(next);
      });
    check();
    const timer = watch ? setInterval(check, 2000) : null;
    return () => {
      live = false;
      if (timer) clearInterval(timer);
    };
  }, [myEmail, watch, present]);
  return status;
}

/**
 * Whether the button is on this page, kept current: it marks the page as the page loads, or
 * later, when it's added, updated or turned back on while the page is open (it then joins the
 * Fennl tabs already open, extension/background.ts; U60).
 */
export function useExtensionPresent(): boolean {
  return useSyncExternalStore(
    watchPresence,
    () => Boolean(extensionVersion()),
    () => false,
  );
}

function watchPresence(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-fennl-extension"],
  });
  return () => observer.disconnect();
}
