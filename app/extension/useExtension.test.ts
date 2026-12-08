import { describe, expect, it } from "vitest";
import { EXTENSION_LATEST, olderVersion, type ExtensionState } from "../../shared/extension";
import { statusOf } from "./useExtension";

// U55 part 4: what Fennl makes of the extension's answer.

const state = (over: Partial<ExtensionState> = {}): ExtensionState => ({
  version: EXTENSION_LATEST,
  connection: "connected",
  email: "june@example.com",
  anySite: true,
  ...over,
});

describe("olderVersion", () => {
  it("compares versions part by part", () => {
    expect(olderVersion("0.4.1", "0.5.0")).toBe(true);
    expect(olderVersion("0.5.0", "0.5.0")).toBe(false);
    expect(olderVersion("0.10.0", "0.9.9")).toBe(false);
    expect(olderVersion("1.0", "1.0.1")).toBe(true);
  });
});

describe("statusOf", () => {
  it("is ready when connected to this account and up to date", () => {
    expect(statusOf(state(), "June@Example.com").kind).toBe("ready");
  });

  it("says what needs fixing", () => {
    expect(statusOf(state({ version: "0.4.1" }), "june@example.com")).toEqual({
      kind: "out_of_date",
      version: "0.4.1",
    });
    expect(
      statusOf(state({ connection: "not_connected", email: null }), "june@example.com"),
    ).toEqual({ kind: "not_connected" });
    expect(statusOf(state({ email: "sam@example.com" }), "june@example.com")).toEqual({
      kind: "other_account",
      email: "sam@example.com",
    });
    expect(
      statusOf(state({ connection: "password_change_required" }), "june@example.com").kind,
    ).toBe("password_change_required");
    expect(statusOf(null, "june@example.com").kind).toBe("unreachable");
  });
});
