import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A finished timer's notification (owner's report 2026-12-12): when the server's alert is on its
// way, the app shows none of its own, or an iPhone shows two.

let alertsOn = true;
vi.mock("./timerAlerts", () => ({
  alertsOn: () => alertsOn,
  alertsTurnedOff: () => false,
  scheduleAlert: async () => "set",
  cancelAlert: () => undefined,
}));
vi.mock("./arrivals", () => ({
  checkArrivals: async () => undefined,
  expectArrival: () => undefined,
}));
vi.mock("../usage/count", () => ({ countFeature: () => undefined }));

const shown = vi.fn();

beforeEach(() => {
  vi.stubGlobal("document", { visibilityState: "hidden" });
  vi.stubGlobal("Notification", { permission: "granted" });
  vi.stubGlobal("navigator", {
    serviceWorker: { ready: Promise.resolve({ showNotification: shown }) },
  });
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  });
  shown.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

async function finish(): Promise<void> {
  const { startTimer, checkTimers, listTimers, stopTimer } = await import("./timers");
  for (const t of listTimers()) stopTimer(t.id);
  startTimer("Bake", 60, null);
  // Let the server's answer ("set") land on the timer.
  await new Promise((resolve) => setTimeout(resolve, 0));
  checkTimers(Date.now() + 61_000);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("a finished timer out of sight", () => {
  it("leaves the notification to the server's alert when one is coming", async () => {
    alertsOn = true;
    await finish();
    expect(shown).not.toHaveBeenCalled();
  });

  it("shows its own when no alert was asked for", async () => {
    alertsOn = false;
    await finish();
    expect(shown).toHaveBeenCalledOnce();
  });
});
