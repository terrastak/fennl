import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMinute,
  checkTimers,
  listTimers,
  pauseTimer,
  resumeTimer,
  setTimeLeft,
  startTimer,
  stopTimer,
  timeLeft,
} from "./timers";

// Timers (U9): pausing holds the time still, and a timer's time can be changed.

const now = () => Date.now();
const only = () => listTimers()[0]!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T18:00:00Z"));
  for (const t of listTimers()) stopTimer(t.id);
});
afterEach(() => vi.useRealTimers());

describe("a timer", () => {
  it("is a recipe's or the person's own", () => {
    startTimer("Simmer", 45 * 60, "Green Chile Stew");
    startTimer("Pasta", 10 * 60, null);
    expect(listTimers().map((t) => [t.label, t.recipeTitle])).toEqual([
      ["Simmer", "Green Chile Stew"],
      ["Pasta", null],
    ]);
  });

  it("holds still while paused, and carries on from there", () => {
    startTimer("Simmer", 10 * 60, null);
    vi.advanceTimersByTime(2 * 60_000);
    pauseTimer(only().id);
    expect(timeLeft(only(), now())).toBe(8 * 60_000);
    vi.advanceTimersByTime(5 * 60_000);
    expect(timeLeft(only(), now())).toBe(8 * 60_000);
    // A minute more while paused.
    addMinute(only().id);
    expect(timeLeft(only(), now())).toBe(9 * 60_000);
    resumeTimer(only().id);
    vi.advanceTimersByTime(60_000);
    expect(timeLeft(only(), now())).toBe(8 * 60_000);
    expect(only().pausedLeft).toBeNull();
  });

  it("can be set to any time, and starts from it", () => {
    startTimer("Bake", 25 * 60, null);
    pauseTimer(only().id);
    setTimeLeft(only().id, 50 * 60 + 30);
    expect(only().pausedLeft).toBeNull();
    expect(timeLeft(only(), now())).toBe((50 * 60 + 30) * 1000);
    vi.advanceTimersByTime(30_000);
    expect(timeLeft(only(), now())).toBe(50 * 60_000);
  });

  it("starts again when a rung one is set", () => {
    startTimer("Rest", 60, null);
    const rung = { ...only(), done: true };
    expect(timeLeft(rung, now() + 120_000)).toBe(0);
    setTimeLeft(only().id, 120);
    expect(only().done).toBe(false);
  });
});

describe("a finished timer", () => {
  // Ringing looks at whether the page is on screen.
  beforeEach(() => vi.stubGlobal("document", { visibilityState: "visible" }));
  afterEach(() => vi.unstubAllGlobals());

  it("says Done! until dismissed, for up to an hour", () => {
    startTimer("Step 3 · 20 minutes", 20 * 60, "Banana bread");
    vi.advanceTimersByTime(20 * 60_000);
    checkTimers();
    expect(only().done).toBe(true);
    vi.advanceTimersByTime(59 * 60_000);
    checkTimers();
    expect(listTimers()).toHaveLength(1);
  });

  it("is seen once the Timers window opens, and unseen again when it next ends", async () => {
    const { openTimers, showView } = await import("./timersView");
    startTimer("Bake", 60, null);
    vi.advanceTimersByTime(60_000);
    checkTimers();
    expect(only().seen).toBe(false);
    openTimers();
    showView(null);
    expect(only()).toMatchObject({ done: true, seen: true });
    addMinute(only().id);
    vi.advanceTimersByTime(60_000);
    checkTimers();
    expect(only().seen).toBe(false);
  });

  it("clears itself an hour after it ended, never dismissed", () => {
    startTimer("20 minutes", 20 * 60, "Banana bread");
    vi.advanceTimersByTime(20 * 60_000);
    checkTimers();
    vi.advanceTimersByTime(60 * 60_000);
    checkTimers();
    expect(listTimers()).toEqual([]);
  });

  it("that ended long ago while Fennl was closed is cleared, not rung", () => {
    startTimer("Rest overnight", 60, null);
    vi.advanceTimersByTime(3 * 60 * 60_000);
    checkTimers();
    expect(listTimers()).toEqual([]);
  });

  it("isn't one that's paused, however long ago it was paused", () => {
    startTimer("Proof", 60 * 60, null);
    pauseTimer(only().id);
    vi.advanceTimersByTime(5 * 60 * 60_000);
    checkTimers();
    expect(listTimers()).toHaveLength(1);
  });
});
