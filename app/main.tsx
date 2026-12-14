import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { noteSeen } from "./extension/setup";
import { extensionVersion } from "./extension/useExtension";
import { ErrorBoundary } from "./problems/ErrorBoundary";
import { watchForProblems } from "./problems/report";
import { fetchOverviewEarly } from "./sync/earlyOverview";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";

// A browser with no recipes downloaded asks for the quick list of them at once (2026-12-14).
fetchOverviewEarly();

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

// Fennl's button here: noted with its version on this browser, and no longer removed (U60).
const buttonVersion = extensionVersion();
if (buttonVersion) noteSeen(buttonVersion);

// Problems (H4): errors nothing caught, and pages that fail to show, are reported to Fennl.
watchForProblems();

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// Keep the app's own files on this device so it opens with no connection (phase C4b). Built
// releases only: in local development the files change on every save. On the live app only at
// its own address: on the admin address (an admin acting as someone, C12) a page opened while not
// acting must go to the console, never the app's kept page (app/offline/sw.js), so one kept
// there before is removed.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  if (__APP_HOSTNAME__ === null || location.hostname === __APP_HOSTNAME__) {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  } else {
    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => Promise.all(registrations.map((r) => r.unregister())))
      .catch(() => undefined);
  }
}
