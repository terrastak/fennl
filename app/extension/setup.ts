import { BROWSER_NAMES, EXTENSION_STORES, type ExtensionBrowser } from "../../shared/extension";
import type { ExtensionStatus } from "./useExtension";

// Setting up Fennl's button (U60, owner's choices 2026-12-13): the steps the Import page's "Get
// started with websites" card shows for this browser, each ticking itself off as it's done.
// Chrome, Edge and Firefox: add it, pin it (optional), connect. Safari, on a Mac, an iPhone or an
// iPad: get it from the App Store, turn it on in Safari, connect. Pure: the card draws what this
// says.

export type SetupBrowser = Exclude<ExtensionBrowser, "none">;

export interface SetupPlatform {
  browser: SetupBrowser;
  /** An iPhone or iPad. */
  phone: boolean;
}

export type StepKey = "add" | "pin" | "turnOn" | "allow" | "connect";

export interface SetupStep {
  key: StepKey;
  title: string;
  optional: boolean;
  done: boolean;
}

export interface SetupFacts {
  /** The button's script is on this page (it's added, and on in this browser). */
  present: boolean;
  status: ExtensionStatus;
  /** The person pressed Skip or Done on the pin step. */
  pinSkipped: boolean;
}

/** Where each browser's people get it, in words. */
export const STORE_NAMES: Record<SetupBrowser, string> = {
  chrome: "the Chrome Web Store",
  edge: "Edge Add-ons",
  firefox: "Firefox Add-ons",
  safari: "the App Store",
};

/** Whether the browser tells the button it's pinned (null when it hasn't said either way). */
export function pinnedKnown(status: ExtensionStatus): boolean | null {
  return status.kind === "ready" && typeof status.state.pinned === "boolean"
    ? status.state.pinned
    : null;
}

export function setupSteps(platform: SetupPlatform, facts: SetupFacts): SetupStep[] {
  const name = BROWSER_NAMES[platform.browser];
  const connected = facts.status.kind === "ready";
  const add: SetupStep =
    platform.browser === "safari"
      ? { key: "add", title: "Get Fennl from the App Store", optional: false, done: facts.present }
      : { key: "add", title: `Add Fennl to ${name}`, optional: false, done: facts.present };
  // Allowed to read recipe sites: Chrome and Edge ask as it's added (the same "Add extension"),
  // Safari as it's turned on; Firefox may ask apart. Shown only when it's here and still can't.
  const allow: SetupStep[] =
    facts.status.kind === "ready" && !facts.status.state.anySite
      ? [{ key: "allow", title: "Let it read recipe sites", optional: false, done: false }]
      : [];
  const connect: SetupStep = {
    key: "connect",
    title: connected ? "Connected to your account" : "Connect to your account",
    optional: false,
    done: connected,
  };
  if (platform.browser === "safari") {
    // Safari only runs the button on Fennl's pages once it's turned on and allowed there, so
    // seeing it here means both steps are done.
    return [
      add,
      { key: "turnOn", title: "Turn it on in Safari", optional: false, done: facts.present },
      ...allow,
      connect,
    ];
  }
  return [
    add,
    {
      key: "pin",
      title: "Pin it next to the address bar",
      optional: true,
      done: facts.present && (facts.pinSkipped || pinnedKnown(facts.status) === true),
    },
    ...allow,
    connect,
  ];
}

/** The step to show open: the first not done. Null once every step is done. */
export function currentStep(steps: SetupStep[]): StepKey | null {
  return steps.find((step) => !step.done)?.key ?? null;
}

/** This browser's store address, or null while its listing isn't live. */
export const storeFor = (browser: SetupBrowser): string | null => EXTENSION_STORES[browser];

/**
 * How the card stands on this device, kept so the Import page draws the right thing from its
 * first frame (pages don't jump): never shown, shown and under way, put off with Not now, or done
 * (Got it, or the button was already working when the card would first have shown).
 */
export type SetupProgress = "new" | "started" | "later" | "done";

const KEY = "fennl:extension-setup";

export function readProgress(): SetupProgress {
  try {
    const value = localStorage.getItem(KEY);
    return value === "started" || value === "later" || value === "done" ? value : "new";
  } catch {
    return "new";
  }
}

/**
 * The card's progress as this page opens, worked out once and kept at once, so the Import page's
 * parts agree from their first frame: just added (the button opens the page with ?setup) carries
 * on; a button already working before the card existed needs nothing; else it starts.
 */
export function startProgress(present: boolean, search: string): SetupProgress {
  const kept = readProgress();
  let progress = kept;
  if (new URLSearchParams(search).has("setup") && kept !== "done") progress = "started";
  // Set up here before and now missing: that's a fix (disabled or removed), said by the notice at
  // the top, never the set-up card again unless asked for (owner's choices 2026-12-13).
  else if (kept === "new") progress = present || seenBefore() ? "done" : "started";
  if (progress !== kept) saveProgress(progress);
  return progress;
}

export function saveProgress(progress: SetupProgress): void {
  try {
    localStorage.setItem(KEY, progress);
  } catch {
    // Storage refused (a private window): the card shows again next time.
  }
}

const restarts = new Set<() => void>();

/** Add it again (the notice, once the button was removed): the card from its first step, in place. */
export function setUpAgain(): void {
  saveProgress("started");
  for (const listener of restarts) listener();
}

/** Told when the card starts over, so the Import page's parts redraw. */
export function onSetUpAgain(listener: () => void): () => void {
  restarts.add(listener);
  return () => restarts.delete(listener);
}

/** The button was seen on this browser before, so its going missing means it was turned off. */
const SEEN = "fennl:extension-seen";
/** It was removed: the page the browser opens then says so (`EXTENSION_REMOVED_PATH`). */
const REMOVED = "fennl:extension-removed";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function seenBefore(): boolean {
  return read(SEEN) !== null;
}

/** The last version of the button seen on this browser ("1": before versions were noted). */
export function seenVersion(): string | null {
  const seen = read(SEEN);
  return seen && seen !== "1" ? seen : null;
}

export function wasRemoved(): boolean {
  return read(REMOVED) !== null;
}

/** The button is here (its version), or forgotten (false). Here again, it's no longer removed. */
export function noteSeen(version: string | false): void {
  try {
    if (version) {
      localStorage.setItem(SEEN, version);
      localStorage.removeItem(REMOVED);
    } else localStorage.removeItem(SEEN);
  } catch {
    // Not kept: nothing is said if it later goes missing.
  }
}

export function noteRemoved(): void {
  try {
    localStorage.setItem(REMOVED, new Date().toISOString());
  } catch {
    // Not kept: the Import page says "disabled or was removed".
  }
}

export const SEEN_KEY = SEEN;
