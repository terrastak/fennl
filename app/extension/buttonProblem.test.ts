import { describe, expect, it } from "vitest";
import { chipWords, goneWhy, problemOf } from "./buttonProblem";

const state = (anySite: boolean) =>
  ({ kind: "ready", state: { anySite } }) as unknown as Parameters<typeof problemOf>[0];

describe("the Fennl button's problems (U60)", () => {
  it("says whether a button gone from a browser it was set up on was removed or disabled", () => {
    expect(problemOf({ kind: "none" }, false, "removed")).toEqual({ kind: "removed" });
    expect(problemOf({ kind: "none" }, false, "disabled")).toEqual({ kind: "off" });
    expect(problemOf({ kind: "none" }, false)).toEqual({ kind: "missing" });
    expect(problemOf({ kind: "none" }, true, "removed")).toBeNull();
    // Removed is known from the page the browser opened; disabled only where a removal would have
    // opened it (Chrome, Edge, Firefox, with a button from 0.7.2 on).
    expect(goneWhy(true, "safari", null)).toBe("removed");
    expect(goneWhy(false, "chrome", "0.7.2")).toBe("disabled");
    expect(goneWhy(false, "firefox", "0.8.0")).toBe("disabled");
    expect(goneWhy(false, "chrome", "0.7.1")).toBe("unknown");
    expect(goneWhy(false, "chrome", null)).toBe("unknown");
    expect(goneWhy(false, "safari", "0.7.2")).toBe("unknown");
    expect(chipWords({ kind: "removed" })).toBe("Fennl’s extension was removed");
    expect(chipWords({ kind: "off" })).toBe("Fennl’s extension is disabled");
  });

  it("names each problem with a fix, and nothing when it works or isn't known yet", () => {
    expect(problemOf({ kind: "not_connected" }, true)).toEqual({ kind: "not_connected" });
    expect(problemOf({ kind: "other_account", email: "a@b.c" }, true)).toEqual({
      kind: "other_account",
      email: "a@b.c",
    });
    expect(problemOf({ kind: "password_change_required" }, true)).toEqual({
      kind: "password",
    });
    expect(problemOf({ kind: "out_of_date", version: "0.3.0" }, true)).toEqual({
      kind: "out_of_date",
      version: "0.3.0",
    });
    expect(problemOf(state(false), true)).toEqual({ kind: "allow" });
    expect(problemOf(state(true), true)).toBeNull();
    expect(problemOf({ kind: "checking" }, true)).toBeNull();
    expect(problemOf({ kind: "unreachable" }, true)).toBeNull();
    expect(chipWords({ kind: "not_connected" })).toBe("Fennl’s extension isn’t connected");
  });
});
