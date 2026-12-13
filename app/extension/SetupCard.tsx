import { useEffect, useState, type ReactNode } from "react";
import { BROWSER_NAMES, extensionBrowser } from "../../shared/extension";
import recipes from "../recipes/recipes.module.css";
import { LogoMark } from "../shell/Logo";
import { connectExtension } from "./connect";
import {
  SEEN_KEY,
  STORE_NAMES,
  currentStep,
  noteSeen,
  onSetUpAgain,
  pinnedKnown,
  saveProgress,
  startProgress,
  setupSteps,
  storeFor,
  type SetupPlatform,
  type SetupProgress,
  type SetupStep,
} from "./setup";
import {
  askExtension,
  extensionVersion,
  openingStatus,
  useExtension,
  useExtensionPresent,
  type ExtensionStatus,
} from "./useExtension";
import styles from "./setupCard.module.css";

// "Get started with websites" (U60, owner's choices 2026-12-13): at the top of the Import page,
// in the page (the drop area and Paste still work beside it), the steps to add Fennl's button,
// each ticking itself off as it's done: add it, pin it (optional), connect (Safari: the App
// Store, turn it on, connect; "Let it read recipe sites" only while it can't). Once they're done,
// "You're set" and Got it, and it's gone for good. Not now shrinks it to one line with Set up.
// Shown from the page's first frame, by what this device last knew (pages don't jump). A
// browser that can't add it on a phone (Chrome on an iPhone, any Android) gets one line instead.

const PIN_SKIPPED = "fennl:extension-pin-skipped";

function readPinSkipped(): boolean {
  try {
    return localStorage.getItem(PIN_SKIPPED) === "1";
  } catch {
    return false;
  }
}

function platformHere(): { platform: SetupPlatform | null; phone: boolean } {
  const touch = navigator.maxTouchPoints > 1;
  const ua = navigator.userAgent;
  const phone = /iPhone|iPad|iPod|Android/.test(ua) || (/Macintosh/.test(ua) && touch);
  const browser = extensionBrowser(ua, touch);
  return { platform: browser === "none" ? null : { browser, phone }, phone };
}

/** The Fennl mark as a small toolbar button. */
function ButtonMark({ ring = false }: { ring?: boolean }) {
  return (
    <span className={ring ? `${styles.mark} ${styles.markRing}` : styles.mark} aria-hidden="true">
      <LogoMark size={ring ? 26 : 20} />
    </span>
  );
}

function Tick() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}

/** How to pin it, in this browser's own words (each browser's help pages, checked 2026-12-13). */
const PIN_HOW: Record<"chrome" | "edge" | "firefox", string> = {
  chrome: "Click Extensions (the puzzle piece) at the top right of Chrome, then Pin beside Fennl.",
  edge: "Click Extensions (the puzzle piece) beside the address bar, then Show in toolbar beside Fennl.",
  firefox:
    "Click the Extensions button (the puzzle piece), then the gear beside Fennl, and choose Pin to Toolbar.",
};

function StepBody({
  step,
  platform,
  status,
  onSkipPin,
}: {
  step: SetupStep;
  platform: SetupPlatform;
  status: ExtensionStatus;
  onSkipPin: () => void;
}): ReactNode {
  const name = BROWSER_NAMES[platform.browser];
  if (step.key === "add") {
    const store = storeFor(platform.browser);
    if (!store) {
      return (
        <p className={styles.hint}>
          Fennl&rsquo;s extension isn&rsquo;t in {STORE_NAMES[platform.browser]} yet.
        </p>
      );
    }
    return (
      <>
        <a
          className={`${recipes.primary} ${styles.go}`}
          href={store}
          target="_blank"
          rel="noopener noreferrer"
        >
          {platform.browser === "safari" ? "Open the App Store" : `Add to ${name}`}
        </a>
        {platform.browser === "safari" ? null : (
          <p className={styles.hint}>
            {name} will ask you to confirm. Choose{" "}
            {platform.browser === "firefox" ? "Add" : "Add extension"}.
          </p>
        )}
      </>
    );
  }
  if (step.key === "pin" && platform.browser !== "safari") {
    return (
      <>
        <p className={styles.hint}>{PIN_HOW[platform.browser]}</p>
        <button type="button" className={styles.quiet} onClick={onSkipPin}>
          {pinnedKnown(status) === null ? "Done" : "Skip"}
        </button>
      </>
    );
  }
  if (step.key === "turnOn") {
    return (
      <p className={styles.hint}>
        {platform.phone
          ? "Open the Settings app, tap Apps › Safari › Extensions › Fennl, and turn on Allow Extension."
          : "Choose Safari › Settings, click Extensions, then tick Fennl."}
      </p>
    );
  }
  if (step.key === "allow") {
    return (
      <>
        <p className={styles.hint}>
          Fennl&rsquo;s extension needs your OK to read the recipe pages you send it.
        </p>
        <button
          type="button"
          className={`${recipes.primary} ${styles.go}`}
          onClick={() => void askExtension({ what: "allowSites" })}
        >
          Allow it
        </button>
      </>
    );
  }
  if (step.key === "connect") return <ConnectBody status={status} />;
  return null;
}

function ConnectBody({ status }: { status: ExtensionStatus }) {
  const [problem, setProblem] = useState(false);
  const connect = () => {
    setProblem(false);
    void connectExtension().then((outcome) => setProblem(!outcome.ok));
  };
  if (status.kind === "other_account") {
    return (
      <>
        <p className={styles.hint}>It&rsquo;s connected to {status.email}.</p>
        <button type="button" className={`${recipes.primary} ${styles.go}`} onClick={connect}>
          Connect it to this account
        </button>
      </>
    );
  }
  if (status.kind === "password_change_required") {
    return (
      <p className={styles.hint}>
        Choose a new password first, in <a href="/settings/account">Settings › Account</a>.
      </p>
    );
  }
  if (status.kind === "not_connected") {
    return (
      <>
        <button type="button" className={`${recipes.primary} ${styles.go}`} onClick={connect}>
          Connect
        </button>
        {problem ? (
          <p className={styles.hint}>It couldn&rsquo;t connect just now. Please try again.</p>
        ) : null}
      </>
    );
  }
  return (
    <p className={styles.hint} role="status">
      Connecting&hellip;
    </p>
  );
}

/** A drawing of the step: the toolbar with Fennl's button, or the puzzle piece's list. */
function Picture({ pin, browser }: { pin: boolean; browser: SetupPlatform["browser"] }) {
  if (pin) {
    return (
      <div className={styles.picture} aria-hidden="true">
        <div className={styles.toolbar}>
          <span className={styles.address}>a recipe site</span>
          <span className={styles.puzzle}>
            <svg viewBox="0 0 24 24">
              <path d="M9 4h4v3a2 2 0 1 0 4 0V4h3v6h-3a2 2 0 1 0 0 4h3v6H9v-3a2 2 0 1 0-4 0v3H4V10h3a2 2 0 1 0 0-4H4V4h5Z" />
            </svg>
          </span>
        </div>
        <div className={styles.menu}>
          <span className={styles.menuTitle}>Extensions</span>
          <span className={styles.menuRow}>
            <ButtonMark />
            <span className={styles.menuName}>Fennl</span>
            <span className={styles.pin}>
              <svg viewBox="0 0 24 24">
                {browser === "edge" ? (
                  <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
                ) : (
                  <path d="M9 4h6l-1 6 3 3H7l3-3-1-6ZM12 13v7" />
                )}
              </svg>
            </span>
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className={styles.picture} aria-hidden="true">
      <div className={styles.toolbar}>
        <span className={styles.address}>a recipe site</span>
        <ButtonMark ring />
      </div>
      <div className={styles.recipeSketch}>
        <span className={styles.sketchTitle}>Lemon Bars</span>
        <span className={styles.line} />
        <span className={styles.line} />
        <span className={styles.lineShort} />
      </div>
      <p className={styles.caption}>Press Fennl on any recipe page.</p>
    </div>
  );
}

function Steps({
  platform,
  steps,
  status,
  onSkipPin,
}: {
  platform: SetupPlatform;
  steps: SetupStep[];
  status: ExtensionStatus;
  onSkipPin: () => void;
}) {
  const open = currentStep(steps);
  return (
    <ol className={styles.steps}>
      {steps.map((step, index) => {
        const isOpen = step.key === open;
        return (
          <li
            key={step.key}
            className={styles.step}
            data-step={step.key}
            data-state={step.done ? "done" : isOpen ? "open" : "waiting"}
          >
            <span className={styles.dot}>{step.done ? <Tick /> : index + 1}</span>
            <div className={styles.stepBody}>
              <span className={styles.stepTitle}>
                {step.title}
                {step.optional ? <span className={styles.optional}> (optional)</span> : null}
                {step.done ? <span className="visually-hidden">, done</span> : null}
              </span>
              {isOpen ? (
                <StepBody step={step} platform={platform} status={status} onSkipPin={onSkipPin} />
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function SetUpCard({
  platform,
  onLater,
  onDone,
}: {
  platform: SetupPlatform;
  onLater: () => void;
  onDone: () => void;
}) {
  const present = useExtensionPresent();
  const [pinSkipped, setPinSkipped] = useState(readPinSkipped);
  const status = useExtension(true);
  const steps = setupSteps(platform, { present, status, pinSkipped });
  const open = currentStep(steps);
  const name = BROWSER_NAMES[platform.browser];

  // Added in another tab (the button opens Fennl there): this page has no button script until it
  // loads again, so it does.
  useEffect(() => {
    if (present) return;
    const reload = (event: StorageEvent) => {
      if (event.key === SEEN_KEY && event.newValue) location.reload();
    };
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, [present]);

  const skipPin = () => {
    try {
      localStorage.setItem(PIN_SKIPPED, "1");
    } catch {
      // Kept for this visit only.
    }
    setPinSkipped(true);
  };

  return (
    <section className={styles.card} aria-labelledby="setup-title">
      <div className={styles.words}>
        <div className={styles.head}>
          <p className={styles.eyebrow}>Get started with websites</p>
          <h2 id="setup-title" className={styles.title}>
            {platform.phone
              ? "Import recipes straight from Safari"
              : "Import any recipe website in one click"}
          </h2>
          <p className={styles.lead}>
            {platform.phone
              ? "Add Fennl to Safari once. Then any recipe page comes into Fennl from Safari’s menu."
              : `Add the Fennl button to ${name}’s toolbar. Visit a recipe site, press the button, and you’re done.`}
          </p>
        </div>
        <Steps platform={platform} steps={steps} status={status} onSkipPin={skipPin} />
        {open === null ? (
          <div className={styles.readyNote} role="status">
            <p className={styles.readyTitle}>You&rsquo;re set. Try it on a recipe you love.</p>
            {platform.phone ? (
              <p className={styles.hint}>
                Open a recipe in Safari, tap the Page Menu beside the address, then Fennl.
              </p>
            ) : (
              <p className={styles.hint}>
                Open any recipe site and press the Fennl button <ButtonMark />. You can also
                right-click any link and choose Import to Fennl, or paste a link onto this page.
              </p>
            )}
            <button type="button" className={`${recipes.primary} ${styles.go}`} onClick={onDone}>
              Got it
            </button>
          </div>
        ) : (
          <button type="button" className={styles.quiet} onClick={onLater}>
            Not now
          </button>
        )}
      </div>
      {platform.phone ? null : <Picture pin={open === "pin"} browser={platform.browser} />}
    </section>
  );
}

/** The top of the Import page: the set-up card, its one-line Not now, or nothing. */
export function ExtensionSetup() {
  const [{ platform, phone }] = useState(platformHere);
  const [progress, setProgress] = useState<SetupProgress>(() => {
    const present = Boolean(extensionVersion());
    const start = startProgress(present, location.search);
    // Everything already works as the page opens (owner's choice 2026-12-13): no card at all;
    // "You're set" is only for steps the person just finished.
    const works =
      platform !== null &&
      currentStep(
        setupSteps(platform, { present, status: openingStatus(), pinSkipped: readPinSkipped() }),
      ) === null;
    return start !== "done" && works ? "done" : start;
  });
  useEffect(() => saveProgress(progress), [progress]);
  useEffect(() => onSetUpAgain(() => setProgress("started")), []);
  // Noted for the "disabled" notice (ButtonNotice), and for a waiting tab to reload.
  useEffect(() => {
    const version = extensionVersion();
    if (version) noteSeen(version);
  }, []);

  if (!platform) {
    return phone && progress !== "done" ? (
      <p className={styles.oneLine}>
        Fennl&rsquo;s extension works in Safari on iPhone and iPad, and on computers.
      </p>
    ) : null;
  }
  if (progress === "done") return null;
  if (progress === "later") {
    return (
      <p className={styles.oneLine}>
        Import from websites with the Fennl button.{" "}
        <button type="button" className={styles.link} onClick={() => setProgress("started")}>
          Set up
        </button>
      </p>
    );
  }
  return (
    <SetUpCard
      platform={platform}
      onLater={() => setProgress("later")}
      onDone={() => setProgress("done")}
    />
  );
}
