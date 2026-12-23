import { useEffect, useState } from "react";

// Keeping the screen on (cook mode since F5; the recipe page too since U71): asked for as the page
// opens, asked again whenever it comes back (the browser lets go when someone switches app or tab),
// and let go when the page closes. Never fails silently: the state says what happened.

/** `resting`: let go after `idleMs` with nobody touching the page, until the next touch. */
export type WakeState = "on" | "off" | "resting" | "unsupported" | "refused";

interface Sentinel {
  release(): Promise<void>;
  released: boolean;
  addEventListener(type: "release", listener: () => void): void;
}

const ACTIVITY = ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "click"] as const;

export function useWakeLock(wanted: boolean, idleMs?: number): WakeState {
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator;
  // What the browser last said, while the screen is wanted on.
  const [state, setState] = useState<"on" | "refused" | "resting" | null>(null);

  useEffect(() => {
    if (!supported || !wanted) return;
    let sentinel: Sentinel | null = null;
    let closed = false;
    let asking = false;
    let resting = false;
    let lastActive = Date.now();
    let idle: ReturnType<typeof setTimeout> | undefined;

    const request = async () => {
      if (closed || asking || document.visibilityState !== "visible") return;
      if (sentinel && !sentinel.released) return;
      asking = true;
      try {
        const lock = navigator as unknown as {
          wakeLock: { request(type: "screen"): Promise<Sentinel> };
        };
        const given = await lock.wakeLock.request("screen");
        if (closed) {
          void given.release();
          return;
        }
        sentinel = given;
        setState("on");
        given.addEventListener("release", () => {
          if (!closed && !resting && document.visibilityState === "visible") setState("refused");
        });
      } catch {
        if (!closed) setState("refused");
      } finally {
        asking = false;
      }
    };

    // Forgotten on the counter: after a while with no touch the screen may sleep again.
    const watchIdle = () => {
      if (idleMs === undefined) return;
      clearTimeout(idle);
      const left = lastActive + idleMs - Date.now();
      if (left > 0) {
        idle = setTimeout(watchIdle, left);
        return;
      }
      resting = true;
      setState("resting");
      void sentinel?.release().catch(() => undefined);
    };
    const wake = () => {
      lastActive = Date.now();
      if (resting) {
        resting = false;
        watchIdle();
      }
      void request();
    };
    const onActivity = (event: Event) => {
      lastActive = Date.now();
      // A refusal is tried again at a tap or a key: the device may allow it by now. Only once the
      // tap has done its own work: an answer drawn in the middle of it would undo turning the
      // switch off.
      if (resting || event.type === "click" || event.type === "keydown") {
        setTimeout(() => {
          if (!closed) wake();
        });
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") wake();
    };

    void request();
    watchIdle();
    document.addEventListener("visibilitychange", onVisible);
    for (const type of ACTIVITY) {
      document.addEventListener(type, onActivity, { passive: true, capture: true });
    }
    return () => {
      closed = true;
      setState(null);
      clearTimeout(idle);
      document.removeEventListener("visibilitychange", onVisible);
      for (const type of ACTIVITY) {
        document.removeEventListener(type, onActivity, { capture: true });
      }
      void sentinel?.release().catch(() => undefined);
    };
  }, [supported, wanted, idleMs]);

  if (!wanted) return "off";
  if (!supported) return "unsupported";
  return state ?? "off";
}
