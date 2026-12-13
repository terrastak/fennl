import { useEffect, useRef, useState } from "react";
import {
  BROWSER_NAMES,
  CONNECT_FINISHED_MESSAGE,
  EXTENSION_STORES,
  extensionBrowser,
  type ExtensionBrowser,
} from "../../shared/extension";
import { authClient, useSession } from "../auth/client";
import { navigate } from "../navigation";
import { PageHeader } from "../pages/PageHeader";
import recipes from "../recipes/recipes.module.css";
import { Link } from "../router";
import { connectExtension, type ConnectOutcome } from "./connect";
import { askExtension, statusOf } from "./useExtension";
import type { ExtensionState } from "../../shared/extension";
import styles from "./extension.module.css";

// /connect-extension (phase E5): connects Fennl's button in this browser to the account. The
// extension opens it once installed, and from its panel; the Import page links to it. Since U55
// part 5 (owner's choices 2026-12-09) it connects by itself as it opens, signed in (sign-in comes
// back here), with nothing to press; nothing is typed into the extension itself. Without the
// extension in this browser it offers the browser's own store. From the panel's "Not you?"
// (?switch) it asks first, offering to sign in as someone else. Once connected, the extension may
// move the tab on to one more step of its own (photos from any site, when that was turned off).

type State =
  | { kind: "checking" }
  | { kind: "absent" }
  | { kind: "switch" }
  | { kind: "connecting" }
  | { kind: "connected" }
  | { kind: "problem"; text: string };

/** The extension's script marks the page when it's installed (extension/page.ts). */
const extensionInstalled = () => Boolean(document.documentElement.dataset.fennlExtension);

const STORE_NAMES: Record<Exclude<ExtensionBrowser, "none">, string> = {
  chrome: "the Chrome Web Store",
  edge: "Edge Add-ons",
  firefox: "Firefox Add-ons",
  safari: "the App Store",
};

const PROBLEMS: Record<Extract<ConnectOutcome, { ok: false }>["problem"], string> = {
  too_many:
    "Ten extensions are connected to your account already. Disconnect one in Settings › Devices, then try again.",
  offline: "Connecting needs a connection. Try again when you're back online.",
  not_while_impersonating: "An extension can't be connected while acting as someone.",
  failed: "The extension couldn't be connected just now. Please try again.",
  no_answer:
    "Fennl's extension didn't answer. Check it's turned on in this browser's extensions, then try again.",
};

function StoreOffer() {
  const browser = extensionBrowser(navigator.userAgent, navigator.maxTouchPoints > 1);
  if (browser === "none") {
    return (
      <p>
        Fennl&rsquo;s extension works in Chrome, Edge, Firefox and Safari on a computer, and in
        Safari on an iPhone or iPad. This browser can&rsquo;t add it.
      </p>
    );
  }
  const store = EXTENSION_STORES[browser];
  if (!store) {
    return (
      <p>
        Fennl&rsquo;s extension for {BROWSER_NAMES[browser]} isn&rsquo;t in {STORE_NAMES[browser]}{" "}
        yet. Once it&rsquo;s added to this browser, it opens this page and connects.
      </p>
    );
  }
  return (
    <>
      <a className={recipes.primary} href={store} target="_blank" rel="noopener noreferrer">
        Add it from {STORE_NAMES[browser]}
      </a>
      <p className={recipes.hint}>Once it&rsquo;s added, it opens this page and connects.</p>
    </>
  );
}

export function ConnectExtensionPage() {
  const user = useSession().data?.user;
  const switching = new URLSearchParams(location.search).has("switch");
  const [state, setState] = useState<State>(() =>
    extensionInstalled()
      ? switching
        ? { kind: "switch" }
        : { kind: "checking" }
      : { kind: "absent" },
  );
  const result = useRef<HTMLParagraphElement>(null);
  const started = useRef(false);

  const connect = async () => {
    setState({ kind: "connecting" });
    const outcome = await connectExtension();
    if (!outcome.ok) {
      setState({ kind: "problem", text: PROBLEMS[outcome.problem] });
      return;
    }
    setState({ kind: "connected" });
    // The extension may now move this tab on to ask about photos (its own page).
    window.postMessage({ type: CONNECT_FINISHED_MESSAGE }, window.location.origin);
  };

  // The extension's script may mark the page a moment after it opens.
  useEffect(() => {
    if (state.kind !== "absent") return;
    const timer = setInterval(() => {
      if (extensionInstalled()) setState(switching ? { kind: "switch" } : { kind: "checking" });
    }, 250);
    return () => clearInterval(timer);
  }, [state.kind, switching]);

  // Connected already to this account: said so. Otherwise connected now, with nothing to press.
  useEffect(() => {
    if (state.kind !== "checking" || !user || started.current) return;
    started.current = true;
    void askExtension({ what: "state" }).then((answer) => {
      const status = statusOf(answer as ExtensionState | null, user.email);
      if (status.kind === "ready") setState({ kind: "connected" });
      else void connect();
    });
  }, [state.kind, user]);

  useEffect(() => {
    if (state.kind === "connected" || state.kind === "problem") result.current?.focus();
  }, [state.kind]);

  const signInAsSomeoneElse = async () => {
    await authClient.signOut();
    navigate(`/sign-in?next=${encodeURIComponent("/connect-extension")}`, { replace: true });
  };

  return (
    <>
      <PageHeader title="Connect the Fennl extension">
        <p>The Fennl button in your browser imports recipes from the pages you visit.</p>
      </PageHeader>
      <section className={styles.card} aria-labelledby="connect-what">
        <h2 id="connect-what">What connecting does</h2>
        <ul className={styles.list}>
          <li>The extension can send pages you choose to Fennl to import.</li>
          <li>It can&rsquo;t see or change your recipes, and it never asks for your password.</li>
          <li>You can disconnect it at any time, from its button or Settings › Devices.</li>
        </ul>
        {state.kind === "absent" ? <StoreOffer /> : null}
        {state.kind === "checking" || state.kind === "connecting" ? (
          <p role="status" className={recipes.hint}>
            Connecting…
          </p>
        ) : null}
        {state.kind === "connected" ? (
          <p ref={result} tabIndex={-1} role="status" className={styles.done}>
            Connected. You can close this tab and use the Fennl button in your browser&rsquo;s
            toolbar.
          </p>
        ) : null}
        {state.kind === "switch" && user ? (
          <>
            <p>
              You&rsquo;re signed in to Fennl as <strong>{user.name}</strong> ({user.email}).
            </p>
            <div className={styles.actions}>
              <button type="button" className={recipes.primary} onClick={() => void connect()}>
                Connect as {user.name}
              </button>
              <button
                type="button"
                className={recipes.secondary}
                onClick={() => void signInAsSomeoneElse()}
              >
                Sign in as someone else
              </button>
            </div>
          </>
        ) : null}
        {state.kind === "problem" ? (
          <>
            <p ref={result} tabIndex={-1} role="alert" className={styles.problem}>
              {state.text}
            </p>
            <button type="button" className={recipes.primary} onClick={() => void connect()}>
              Try again
            </button>
          </>
        ) : null}
        <p className={recipes.hint}>
          <Link href="/settings/devices">Settings › Devices</Link> lists every connected extension.
        </p>
      </section>
    </>
  );
}
