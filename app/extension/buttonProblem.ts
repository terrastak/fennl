import { useEffect, useReducer, useState } from "react";
import { EXTENSION_REMOVED_SINCE, extensionBrowser, olderVersion } from "../../shared/extension";
import { noteSeen, onSetUpAgain, seenVersion, startProgress, wasRemoved } from "./setup";
import {
  extensionVersion,
  useExtension,
  useExtensionPresent,
  type ExtensionStatus,
} from "./useExtension";

// What's wrong with the Fennl button once it's set up (U60), for ./ButtonNotice.tsx.
export type ButtonProblem =
  | { kind: "off" }
  | { kind: "removed" }
  | { kind: "missing" }
  | { kind: "not_connected" }
  | { kind: "other_account"; email: string }
  | { kind: "password" }
  | { kind: "allow" }
  | { kind: "out_of_date"; version: string };

const LATER = "fennl:extension-notice-later";

function readLater(): string | null {
  try {
    return localStorage.getItem(LATER);
  } catch {
    return null;
  }
}

function keepLater(kind: string | null) {
  try {
    if (kind) localStorage.setItem(LATER, kind);
    else localStorage.removeItem(LATER);
  } catch {
    // Kept for this visit only.
  }
}

/** Why a button set up here is gone, as far as this browser can tell. */
export type Gone = "removed" | "disabled" | "unknown";

/**
 * Removed when the page the browser opens then noted it; disabled when the button here was one that
 * sets that page, in a browser that opens it (Chrome, Edge, Firefox), and it didn't open; else
 * Fennl can't tell (Safari, or an older button).
 */
export function goneWhy(removed: boolean, browser: string, version: string | null): Gone {
  if (removed) return "removed";
  const opensPage = browser === "chrome" || browser === "edge" || browser === "firefox";
  return opensPage && version && !olderVersion(version, EXTENSION_REMOVED_SINCE)
    ? "disabled"
    : "unknown";
}

/**
 * What's wrong, once set up on this browser. Set up means the button was here (Got it, or it already
 * worked when the card would have shown), so its going missing means it was disabled or removed.
 */
export function problemOf(
  status: ExtensionStatus,
  present: boolean,
  gone: Gone = "unknown",
): ButtonProblem | null {
  switch (status.kind) {
    case "none":
      if (present) return null;
      return gone === "removed"
        ? { kind: "removed" }
        : gone === "disabled"
          ? { kind: "off" }
          : { kind: "missing" };
    case "not_connected":
      return { kind: "not_connected" };
    case "other_account":
      return { kind: "other_account", email: status.email };
    case "password_change_required":
      return { kind: "password" };
    case "out_of_date":
      return { kind: "out_of_date", version: status.version };
    case "ready":
      return status.state.anySite ? null : { kind: "allow" };
    default:
      return null;
  }
}

/** The chip's few words for each problem (the owner's wording, 2026-12-13). */
export function chipWords(problem: ButtonProblem): string {
  switch (problem.kind) {
    case "off":
      return "Fennl’s extension is disabled";
    case "removed":
      return "Fennl’s extension was removed";
    case "missing":
      return "Fennl’s extension is disabled or removed";
    case "not_connected":
      return "Fennl’s extension isn’t connected";
    case "other_account":
      return "Fennl’s extension is on another account";
    case "password":
      return "Fennl’s extension needs a new password";
    case "allow":
      return "Fennl’s extension needs your OK";
    case "out_of_date":
      return "Fennl’s extension needs an update";
  }
}

/** The problem with the Fennl button on this browser, and whether its line is shrunk to a chip. */
export function useButtonProblem() {
  const status = useExtension();
  const present = useExtensionPresent();
  const [later, setLater] = useState(readLater);
  // Add it again starts the set-up card, which then says it all.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onSetUpAgain(redraw), []);
  // Before it's set up, the set-up card says it all.
  const setUp = startProgress(present, location.search) === "done";
  const gone = goneWhy(
    wasRemoved(),
    extensionBrowser(navigator.userAgent, navigator.maxTouchPoints > 1),
    seenVersion(),
  );
  const problem = setUp ? problemOf(status, present, gone) : null;
  // Here (perhaps joined after the page opened): noted with its version, no longer removed.
  useEffect(() => {
    const version = extensionVersion();
    if (present && version) noteSeen(version);
  }, [present]);
  const shrunk = problem !== null && later === problem.kind;
  // Fixed: forget Not now, so the next problem shows in full.
  const settled = status.kind !== "checking" && status.kind !== "unreachable";
  useEffect(() => {
    if (settled && !problem) keepLater(null);
  }, [settled, problem]);
  return {
    problem,
    shrunk,
    shrink: () => {
      if (!problem) return;
      keepLater(problem.kind);
      setLater(problem.kind);
    },
    open: () => {
      keepLater(null);
      setLater(null);
    },
  };
}
