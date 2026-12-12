import { useEffect, useState } from "react";
import { WarmNote } from "../ui/WarmNote";
import { Link } from "../router";
import importStyles from "../import/import.module.css";
import { LAPTOP_ICONS } from "../recipes/laptopIcons";
import { extensionLinks } from "./api";
import { useExtension, type ExtensionStatus } from "./useExtension";

// "From a website" on the Import page (U55 part 4, owner's choices 2026-12-08): shown only when
// something about Fennl's button in the browser needs fixing, in one line with at most one fix:
// not added anywhere yet (a calm invitation, owner's choice 2026-12-12), not connected, connected
// to another account, a password to change first, or out of date after Fennl asked it to update
// itself. Nothing when it's ready, still being asked, or connected in another browser.

const CONNECT = "/connect-extension";

function wordsFor(
  status: ExtensionStatus,
): { text: string; fix?: { label: string; href: string } } | null {
  switch (status.kind) {
    case "none":
      return {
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
        text: `Fennl’s button is out of date (version ${status.version}). Your browser updates it by itself within a few hours; one added by hand needs its new version added.`,
      };
    default:
      return null;
  }
}

export function WebsiteCard() {
  const status = useExtension();
  // Without the button here: is it connected anywhere? Someone who set it up in another browser
  // already knows it, so nothing is said (owner's choice 2026-12-12: only what can be fixed).
  // Nothing shows until that's known, so the note never appears and then goes.
  const [elsewhere, setElsewhere] = useState<boolean | null>(null);
  useEffect(() => {
    if (status.kind !== "none") return;
    let live = true;
    void extensionLinks().then((links) => {
      if (live) setElsewhere(Boolean(links && links.length > 0));
    });
    return () => {
      live = false;
    };
  }, [status.kind]);
  if (status.kind === "none" && elsewhere !== false) return null;
  const words = wordsFor(status);
  if (!words) return null;
  const invitation = status.kind === "none";
  return (
    <WarmNote
      className={importStyles.websiteCard}
      title="From a website"
      titleId="import-website-title"
      titleClassName={importStyles.smallTitle}
      calm={invitation}
      icon={invitation ? LAPTOP_ICONS.globe : undefined}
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
