import { describe, expect, it } from "vitest";
import { chipWords, problemOf } from "./buttonProblem";

const state = (anySite: boolean) =>
  ({ kind: "ready", state: { anySite } }) as unknown as Parameters<typeof problemOf>[0];

describe("the Fennl button's problems (U60)", () => {
  it("says it's disabled when it's gone from a browser it was set up on", () => {
    expect(problemOf({ kind: "none" }, false)).toEqual({ kind: "off" });
    expect(chipWords({ kind: "off" })).toBe("The Fennl button is disabled");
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
    expect(chipWords({ kind: "not_connected" })).toBe("The Fennl button isn’t connected");
  });
});
