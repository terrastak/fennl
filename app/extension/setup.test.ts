import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtensionState } from "../../shared/extension";
import {
  currentStep,
  onSetUpAgain,
  setUpAgain,
  setupSteps,
  startProgress,
  type SetupFacts,
} from "./setup";
import type { ExtensionStatus } from "./useExtension";

// Setting up Fennl's button (U60): the steps for each browser, ticking themselves off.

const state = (extra: Partial<ExtensionState> = {}): ExtensionState => ({
  version: "0.7.0",
  connection: "connected",
  email: "june@example.com",
  anySite: true,
  ...extra,
});
const ready = (extra: Partial<ExtensionState> = {}): ExtensionStatus => ({
  kind: "ready",
  state: state(extra),
});
const facts = (over: Partial<SetupFacts>): SetupFacts => ({
  present: false,
  status: { kind: "none" },
  pinSkipped: false,
  ...over,
});
const chrome = { browser: "chrome", phone: false } as const;
const iphone = { browser: "safari", phone: true } as const;

describe("setting up Fennl's button", () => {
  it("in Chrome: add it, pin it (optional), connect", () => {
    const steps = setupSteps(chrome, facts({}));
    expect(steps.map((s) => [s.key, s.title, s.optional])).toEqual([
      ["add", "Add Fennl to Chrome", false],
      ["pin", "Pin it next to the address bar", true],
      ["connect", "Connect to your account", false],
    ]);
    expect(currentStep(steps)).toBe("add");
  });

  it("ticks off as it's added, connected and pinned", () => {
    const added = setupSteps(chrome, facts({ present: true, status: { kind: "checking" } }));
    expect(currentStep(added)).toBe("pin");
    const connected = setupSteps(
      chrome,
      facts({ present: true, status: ready({ pinned: false }) }),
    );
    expect(connected.at(-1)).toMatchObject({ title: "Connected to your account", done: true });
    expect(currentStep(connected)).toBe("pin");
    expect(
      currentStep(setupSteps(chrome, facts({ present: true, status: ready({ pinned: true }) }))),
    ).toBeNull();
    // Skipped, or a browser that doesn't say: the person's Skip or Done finishes it.
    expect(
      currentStep(setupSteps(chrome, facts({ present: true, status: ready(), pinSkipped: true }))),
    ).toBeNull();
  });

  it("asks for every site only when it's here and can't read them", () => {
    const steps = setupSteps(
      { browser: "firefox", phone: false },
      facts({ present: true, status: ready({ anySite: false, pinned: true }) }),
    );
    expect(steps.map((s) => s.key)).toEqual(["add", "pin", "allow", "connect"]);
    expect(currentStep(steps)).toBe("allow");
  });

  it("in Safari on an iPhone: the App Store, turn it on, connect", () => {
    const steps = setupSteps(iphone, facts({}));
    expect(steps.map((s) => s.title)).toEqual([
      "Get Fennl from the App Store",
      "Turn it on in Safari",
      "Connect to your account",
    ]);
    // Seen on Fennl's page means it's added and on.
    expect(
      currentStep(setupSteps(iphone, facts({ present: true, status: { kind: "checking" } }))),
    ).toBe("connect");
  });
});

describe("where the card starts on this device", () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("starts without the button, and needs nothing when it already works", () => {
    expect(startProgress(false, "")).toBe("started");
    expect(startProgress(true, "")).toBe("started");
    kept.clear();
    expect(startProgress(true, "")).toBe("done");
  });

  it("a button set up here before and now missing is a fix, not the card again", () => {
    kept.set("fennl:extension-seen", "1");
    expect(startProgress(false, "")).toBe("done");
    // Add it again: the card from its first step, kept while the button is still missing.
    let told = 0;
    const stop = onSetUpAgain(() => (told += 1));
    setUpAgain();
    stop();
    expect(told).toBe(1);
    expect(startProgress(false, "")).toBe("started");
  });

  it("carries on when the button has just been added, unless it was finished before", () => {
    kept.set("fennl:extension-setup", "later");
    expect(startProgress(true, "?setup")).toBe("started");
    kept.set("fennl:extension-setup", "done");
    expect(startProgress(true, "?setup")).toBe("done");
  });
});
