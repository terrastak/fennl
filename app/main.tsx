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
// releases only: in local development the files change on every save.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
}
