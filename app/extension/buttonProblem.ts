import { useEffect, useReducer, useState } from "react";
import { onSetUpAgain, startProgress } from "./setup";
import { useExtension, useExtensionPresent, type ExtensionStatus } from "./useExtension";

// What's wrong with the Fennl button once it's set up (U60), for ./ButtonNotice.tsx.
export type ButtonProblem =
  | { kind: "off" }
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

/**
 * What's wrong, once set up on this browser. Set up means the button was here (Got it, or it already
 * worked when the card would have shown), so its going missing means it was disabled or removed
 * (Fennl can't tell which).
 */
export function problemOf(status: ExtensionStatus, present: boolean): ButtonProblem | null {
  switch (status.kind) {
    case "none":
      return present ? null : { kind: "off" };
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
      return "The Fennl button is disabled";
    case "not_connected":
      return "The Fennl button isn’t connected";
    case "other_account":
      return "The Fennl button is on another account";
    case "password":
      return "The Fennl button needs a new password";
    case "allow":
      return "The Fennl button needs your OK";
    case "out_of_date":
      return "The Fennl button needs an update";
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
  const problem = setUp ? problemOf(status, present) : null;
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
