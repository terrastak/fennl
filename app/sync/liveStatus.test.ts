import { describe, expect, it } from "vitest";
import { liveStatusText, STARTING, type SyncPhase } from "./status";

// The live app's frame says only "Offline" (owner's choice 2026-12-12).
describe("the live app's sync line", () => {
  it("says Offline, and nothing for every other state", () => {
    const phases: SyncPhase[] = [
      "starting",
      "saved",
      "syncing",
      "waiting",
      "offline",
      "signed_out",
      "upgrade",
      "unavailable",
    ];
    const said = phases.map((phase) => liveStatusText({ ...STARTING, phase, pending: 2 }));
    expect(said).toEqual([null, null, null, null, "Offline", null, null, null]);
  });
});
