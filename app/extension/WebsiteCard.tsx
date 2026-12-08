import { useEffect, useState } from "react";
import { WarmNote } from "../ui/WarmNote";
import { Link } from "../router";
import importStyles from "../import/import.module.css";
import { useExtension, type ExtensionStatus } from "./useExtension";

// "From a website" on the Import page (U55 part 4, owner's choices 2026-12-08): shown only when
// something about Fennl's button in the browser needs fixing, in one line with at most one fix:
// not added (or added on another computer only), not connected, connected to another account,
// a password to change first, or out of date after Fennl asked it to update itself. Nothing when
// it's ready, or still being asked.

const CONNECT = "/connect-extension";

function wordsFor(
  status: ExtensionStatus,
  elsewhere: boolean,
): { text: string; fix?: { label: string; href: string } } | null {
  switch (status.kind) {
    case "none":
      return elsewhere
        ? {
            text: "Fennl’s button is connected on another computer, but not in this browser.",
            fix: { label: "Add it here", href: CONNECT },
          }
        : {
            text: "Import recipes from any website with Fennl’s button in your browser.",
            fix: { label: "Add Fennl’s button", href: CONNECT },
          };
    case "not_connected":
      return {
        text: "Fennl’s button is in this browser but isn’t connected to your account.",
        fix: { label: "Connect it", href: CONNECT },
      };
    case "other_account":
      return {
        text: `Fennl’s button is connected to ${status.email}, not this account.`,
        fix: { label: "Connect it to this account", href: CONNECT },
      };
    case "password_change_required":
      return {
        text: "Fennl’s button can’t import until you choose a new password.",
        fix: { label: "Choose a new password", href: "/settings/account" },
      };
    case "out_of_date":
      return {
        text: `Fennl’s button is out of date (version ${status.version}). Chrome updates it by itself within a few hours; one added by hand needs its new version added.`,
      };
    default:
      return null;
  }
}

export function WebsiteCard() {
  const status = useExtension();
  // Without the button here: connected on another computer? Asked once.
  const [elsewhere, setElsewhere] = useState(false);
  useEffect(() => {
    if (status.kind !== "none") return;
    let live = true;
    void fetch("/api/extension/links")
      .then((res) => (res.ok ? (res.json() as Promise<unknown[]>) : []))
      .then((links) => {
        if (live) setElsewhere(Array.isArray(links) && links.length > 0);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [status.kind]);
  const words = wordsFor(status, elsewhere);
  if (!words) return null;
  return (
    <WarmNote
      className={importStyles.websiteCard}
      title="From a website"
      titleId="import-website-title"
      titleClassName={importStyles.smallTitle}
    >
      <p data-extension-status={status.kind}>
        {words.text}
        {words.fix ? (
          <>
            {" "}
            <Link href={words.fix.href}>{words.fix.label}</Link>
          </>
        ) : null}
      </p>
    </WarmNote>
  );
}
