import { useState, type ReactNode } from "react";
import { BROWSER_NAMES, extensionBrowser } from "../../shared/extension";
import { Link } from "../router";
import recipes from "../recipes/recipes.module.css";
import { connectExtension } from "./connect";
import { chipWords, type ButtonProblem } from "./buttonProblem";
import { setUpAgain } from "./setup";
import { askExtension } from "./useExtension";
import styles from "./setupCard.module.css";

// When the Fennl button needs something (U60, owner's choices 2026-12-13): once it's set up (the
// set-up card covers everything before), a soft blue line at the top of the Import page says
// what's wrong with one fix: disabled or removed (it worked on this browser before), not
// connected (after the person disconnected it), connected to another account, a password to
// change first, not allowed to read recipe sites, or out of date after the browser didn't update
// it by itself. Not now shrinks it to a small grey chip beside the page's title ("The Fennl button
// is disabled"), which opens it again; kept on this device until the problem changes. Both go by
// themselves once it's fixed. Never red: nothing is lost, websites just can't be imported yet.

function browserHere() {
  const touch = navigator.maxTouchPoints > 1;
  const browser = extensionBrowser(navigator.userAgent, touch);
  const phone = /iPhone|iPad|iPod/.test(navigator.userAgent) || touch;
  return { browser, phone };
}

/** How to turn it back on, in each browser's own words (their help pages, checked 2026-12-13). */
function turnOnHow(): string {
  const { browser, phone } = browserHere();
  switch (browser) {
    case "chrome":
      return "In Chrome, choose More (⋮) › Extensions › Manage Extensions, then turn on Fennl’s switch.";
    case "edge":
      return "In Edge, click Extensions (the puzzle piece) › Manage Extensions, then turn on Fennl’s switch.";
    case "firefox":
      return "In Firefox, open the menu › Add-ons and themes › Extensions, then turn on Fennl.";
    case "safari":
      return phone
        ? "Open the Settings app, tap Apps › Safari › Extensions › Fennl, and turn on Allow Extension."
        : "Choose Safari › Settings, click Extensions, then tick Fennl.";
    default:
      return "Turn Fennl on in this browser’s extensions.";
  }
}

/** The grey chip beside the page's title, after Not now. */
export function ButtonChip({ problem, onOpen }: { problem: ButtonProblem; onOpen: () => void }) {
  return (
    <button type="button" className={styles.chip} aria-expanded={false} onClick={onOpen}>
      <span className={styles.chipDot} aria-hidden="true" />
      {chipWords(problem)}
      <svg className={styles.chipArrow} viewBox="0 0 24 24" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
  );
}

/** The soft blue line at the top of the Import page. */
export function ButtonNotice({
  problem,
  onLater,
}: {
  problem: ButtonProblem;
  onLater: () => void;
}) {
  const { browser } = browserHere();
  const name = browser === "none" ? "this browser" : BROWSER_NAMES[browser];
  const [howOpen, setHowOpen] = useState(false);
  const reconnect = () => void connectExtension().then(() => location.reload());
  let text: string;
  let fix: ReactNode = null;
  switch (problem.kind) {
    case "off":
      text = `Fennl’s extension is disabled in ${name}, so websites can’t be imported.`;
      fix = (
        <button
          type="button"
          className={`${recipes.primary} ${styles.go}`}
          aria-expanded={howOpen}
          onClick={() => setHowOpen((was) => !was)}
        >
          Help me fix it
        </button>
      );
      break;
    case "removed":
      text = `Fennl’s extension was removed from ${name}, so websites can’t be imported.`;
      fix = (
        <button type="button" className={`${recipes.primary} ${styles.go}`} onClick={setUpAgain}>
          Add it again
        </button>
      );
      break;
    case "missing":
      text = `Fennl’s extension is disabled or was removed from ${name}, so websites can’t be imported.`;
      fix = (
        <button
          type="button"
          className={`${recipes.primary} ${styles.go}`}
          aria-expanded={howOpen}
          onClick={() => setHowOpen((was) => !was)}
        >
          Help me fix it
        </button>
      );
      break;
    case "not_connected":
      text = "Fennl’s extension isn’t connected to your account.";
      fix = (
        <button type="button" className={`${recipes.primary} ${styles.go}`} onClick={reconnect}>
          Connect it
        </button>
      );
      break;
    case "other_account":
      text = `Fennl’s extension is connected to ${problem.email}, not this account.`;
      fix = (
        <button type="button" className={`${recipes.primary} ${styles.go}`} onClick={reconnect}>
          Connect it to this account
        </button>
      );
      break;
    case "password":
      text = "Fennl’s extension can’t import until you choose a new password.";
      fix = (
        <Link className={`${recipes.primary} ${styles.go}`} href="/settings/account">
          Choose a new password
        </Link>
      );
      break;
    case "allow":
      text = "Fennl’s extension needs your OK to read the recipe pages you send it.";
      fix = (
        <button
          type="button"
          className={`${recipes.primary} ${styles.go}`}
          onClick={() => void askExtension({ what: "allowSites" })}
        >
          Allow it
        </button>
      );
      break;
    case "out_of_date":
      text = `Fennl’s extension is out of date (version ${problem.version}). Your browser updates it by itself within a few hours; one added by hand needs its new version added.`;
      break;
  }
  return (
    <section
      className={styles.notice}
      aria-label="Fennl’s extension"
      data-extension-status={problem.kind}
    >
      <div className={styles.noticeBody}>
        <p className={styles.noticeText}>
          <svg className={styles.noticeIcon} viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v5M12 8h.01" />
          </svg>
          <span>{text}</span>
        </p>
        <div className={styles.noticeActions}>
          {fix}
          <button type="button" className={styles.noticeLater} onClick={onLater}>
            Not now
          </button>
        </div>
        {problem.kind === "off" && howOpen ? (
          <p className={styles.noticeHow}>{turnOnHow()}</p>
        ) : null}
        {problem.kind === "missing" && howOpen ? (
          <p className={styles.noticeHow}>
            {turnOnHow()} Not there?{" "}
            <button type="button" className={recipes.textButton} onClick={setUpAgain}>
              Add it again
            </button>
          </p>
        ) : null}
      </div>
    </section>
  );
}
