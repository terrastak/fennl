import { describe, expect, it } from "vitest";
import { chipWords, problemOf } from "./buttonProblem";

const state = (anySite: boolean) =>
  ({ kind: "ready", state: { anySite } }) as unknown as Parameters<typeof problemOf>[0];

describe("the Fennl button's problems (U60)", () => {
  it("says it's disabled only when it worked here before and is gone now", () => {
    expect(problemOf({ kind: "none" }, false, true)).toEqual({ kind: "off" });
    expect(problemOf({ kind: "none" }, false, false)).toBeNull();
    expect(chipWords({ kind: "off" })).toBe("The Fennl button is disabled");
  });

  it("names each problem with a fix, and nothing when it works or isn't known yet", () => {
    expect(problemOf({ kind: "not_connected" }, true, true)).toEqual({ kind: "not_connected" });
    expect(problemOf({ kind: "other_account", email: "a@b.c" }, true, true)).toEqual({
      kind: "other_account",
      email: "a@b.c",
    });
    expect(problemOf({ kind: "password_change_required" }, true, true)).toEqual({
      kind: "password",
    });
    expect(problemOf({ kind: "out_of_date", version: "0.3.0" }, true, true)).toEqual({
      kind: "out_of_date",
      version: "0.3.0",
    });
    expect(problemOf(state(false), true, true)).toEqual({ kind: "allow" });
    expect(problemOf(state(true), true, true)).toBeNull();
    expect(problemOf({ kind: "checking" }, true, true)).toBeNull();
    expect(problemOf({ kind: "unreachable" }, true, true)).toBeNull();
    expect(chipWords({ kind: "not_connected" })).toBe("The Fennl button isn’t connected");
  });
});
