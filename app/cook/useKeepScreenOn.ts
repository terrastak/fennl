import { useId, useState } from "react";
import { useWakeLock, type WakeState } from "./wakeLock";

// What the "Keep screen on" switch does (U71, `KeepScreenOn.tsx`): on the recipe page it starts off
// and is remembered on this device; in cook mode it starts on every time.

const WHY: Partial<Record<WakeState, string>> = {
  unsupported:
    "This browser can’t keep the screen on. In your device’s settings, choose a longer time before the screen locks (Auto-Lock on an iPhone).",
  refused:
    "This device isn’t letting Fennl keep the screen on. Low Power Mode or a low battery can stop it. You can also choose a longer time before the screen locks in your device’s settings (Auto-Lock on an iPhone).",
};

/** On the recipe page, a screen nobody has touched for this long may sleep again. */
const FORGOTTEN_MS = 2 * 60 * 60 * 1000;

const KEY = "fennl:keep-screen-on";

function remembered(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

function remember(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, "on");
    else localStorage.removeItem(KEY);
  } catch {
    // Not remembered; it still holds on this page.
  }
}

export interface ScreenOn {
  on: boolean;
  /** Why it isn't working, or null when nothing is wrong. */
  why: string | null;
  whyOpen: boolean;
  whyId: string;
  setOn: (on: boolean) => void;
  setWhyOpen: (open: boolean) => void;
}

export function useKeepScreenOn(where: "recipe" | "cook"): ScreenOn {
  const cooking = where === "cook";
  const [on, setOn] = useState(() => cooking || remembered());
  const [whyOpen, setWhyOpen] = useState(false);
  const whyId = useId();
  const state = useWakeLock(on, cooking ? undefined : FORGOTTEN_MS);
  return {
    on,
    why: WHY[state] ?? null,
    whyOpen,
    whyId,
    setOn: (next) => {
      setOn(next);
      setWhyOpen(false);
      // Turning it off in cook mode is for this time only: cook mode always starts with it on.
      if (!cooking) remember(next);
    },
    setWhyOpen,
  };
}
