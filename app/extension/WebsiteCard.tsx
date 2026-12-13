import { useState } from "react";
import { BROWSER_NAMES, extensionBrowser } from "../../shared/extension";
import { WarmNote } from "../ui/WarmNote";
import { Link } from "../router";
import importStyles from "../import/import.module.css";
import recipes from "../recipes/recipes.module.css";
import { connectExtension } from "./connect";
import { noteSeen, seenBefore, startProgress } from "./setup";
import {
  askExtension,
  extensionVersion,
  useExtension,
  useExtensionPresent,
  type ExtensionStatus,
} from "./useExtension";

// "From a website" on the Import page (U55 part 4; U60, owner's choices 2026-12-13): once Fennl's
// button is set up (the set-up card, ./SetupCard.tsx, covers everything before), only when
// something about it needs fixing, in one line with one fix: turned off or removed (it was here
// before, on this browser), not connected (after the person disconnected it), connected to
// another account, a password to change first, not allowed to read recipe sites, or out of date
// after the browser didn't update it by itself. Nothing when it works.

type Fix = { label: string; href: string } | { label: string; act: () => void };

/** How to turn it back on, in each browser's own words (their help pages, checked 2026-12-13). */
function turnOnHow(): string {
  const touch = navigator.maxTouchPoints > 1;
  const browser = extensionBrowser(navigator.userAgent, touch);
  const phone = /iPhone|iPad|iPod/.test(navigator.userAgent) || touch;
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

function browserName(): string {
  const browser = extensionBrowser(navigator.userAgent, navigator.maxTouchPoints > 1);
  return browser === "none" ? "this browser" : BROWSER_NAMES[browser];
}

function wordsFor(status: ExtensionStatus): { text: string; fix?: Fix } | null {
  switch (status.kind) {
    case "not_connected":
      return {
        text: "Fennl’s button is in this browser but isn’t connected to your account.",
        fix: {
          label: "Connect it",
          act: () => void connectExtension().then(() => location.reload()),
        },
      };
    case "other_account":
      return {
        text: `Fennl’s button is connected to ${status.email}, not this account.`,
        fix: {
          label: "Connect it to this account",
          act: () => void connectExtension().then(() => location.reload()),
        },
      };
    case "password_change_required":
      return {
        text: "Fennl’s button can’t import until you choose a new password.",
        fix: { label: "Choose a new password", href: "/settings/account" },
      };
    case "out_of_date":
      return {
        text: `Fennl’s button is out of date (version ${status.version}). Your browser updates it by itself within a few hours; one added by hand needs its new version added.`,
      };
    case "ready":
      return status.state.anySite
        ? null
        : {
            text: "Fennl’s button needs your OK to read the recipe pages you send it.",
            fix: { label: "Allow it", act: () => void askExtension({ what: "allowSites" }) },
          };
    default:
      return null;
  }
}

function TurnedOff() {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <WarmNote
      className={importStyles.websiteCard}
      title="From a website"
      titleId="import-website-title"
      titleClassName={importStyles.smallTitle}
    >
      <p data-extension-status="off">
        Fennl&rsquo;s button isn&rsquo;t working in {browserName()}. It may have been turned off.{" "}
        <button
          type="button"
          className={recipes.textButton}
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
        >
          Show me how to turn it on
        </button>{" "}
        <button
          type="button"
          className={recipes.textButton}
          onClick={() => {
            noteSeen(false);
            setHidden(true);
          }}
        >
          Hide
        </button>
      </p>
      {open ? <p>{turnOnHow()}</p> : null}
    </WarmNote>
  );
}

export function WebsiteCard() {
  const status = useExtension();
  const present = useExtensionPresent();
  // Before it's set up, the set-up card at the top of the page says it all.
  if (startProgress(Boolean(extensionVersion()), location.search) !== "done") return null;
  if (status.kind === "none") return !present && seenBefore() ? <TurnedOff /> : null;
  const words = wordsFor(status);
  if (!words) return null;
  const fix = words.fix;
  return (
    <WarmNote
      className={importStyles.websiteCard}
      title="From a website"
      titleId="import-website-title"
      titleClassName={importStyles.smallTitle}
    >
      <p data-extension-status={status.kind}>
        {words.text}
        {fix ? (
          <>
            {" "}
            {"href" in fix ? (
              <Link href={fix.href}>{fix.label}</Link>
            ) : (
              <button type="button" className={recipes.textButton} onClick={fix.act}>
                {fix.label}
              </button>
            )}
          </>
        ) : null}
      </p>
    </WarmNote>
  );
}
