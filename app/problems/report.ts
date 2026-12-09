import { pageOf, type BrowserProblemReport } from "../../shared/problems";

// What went wrong in this browser, sent to Fennl for Records › Problems (H4): the error's words,
// where in the code, the page (with ids taken out) and the release, never recipe text or what was
// typed. The same error goes once every 10 minutes at most, 20 a page load, and nothing while the
// person is offline. The server notes who, when signed in, and nothing while an admin acts as them.

const SAME_AGAIN_MS = 10 * 60 * 1000;
const MOST_PER_LOAD = 20;
const sent = new Map<string, number>();
let count = 0;

const release = () => (typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev");

/** Sends a report; never throws. */
export function reportProblem(problem: {
  kind: BrowserProblemReport["kind"];
  message: string;
  stack?: string | undefined;
}): void {
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const key = `${problem.kind}|${problem.message}`;
    const now = Date.now();
    if ((sent.get(key) ?? 0) > now - SAME_AGAIN_MS || count >= MOST_PER_LOAD) return;
    sent.set(key, now);
    count += 1;
    const report: BrowserProblemReport = {
      kind: problem.kind,
      message: problem.message.slice(0, 2000),
      page: pageOf(location.pathname),
      release: release(),
      ...(problem.stack ? { stack: problem.stack.slice(0, 8000) } : {}),
    };
    void fetch("/api/problems", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(report),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Reporting must never break the app.
  }
}

/** An error of any kind as words and a stack. */
export function describe(error: unknown): { message: string; stack?: string | undefined } {
  if (error instanceof Error) {
    return { message: `${error.name}: ${error.message}`, stack: error.stack };
  }
  return { message: typeof error === "string" ? error : "An error with no words" };
}

/** Errors nothing caught: reported once each. Called once, at start. */
export function watchForProblems(): void {
  window.addEventListener("error", (event) => {
    // A picture or script that didn't load is an `Event`, not an error: those aren't reported.
    if (!(event.error instanceof Error) && !event.message) return;
    reportProblem({ kind: "error", ...describe(event.error ?? event.message) });
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportProblem({ kind: "error", ...describe(event.reason) });
  });
}
