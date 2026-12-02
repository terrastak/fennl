import { describe, expect, it } from "vitest";
import { movedTo, partOf, partPath } from "./settingsParts";

describe("Settings' parts (U37)", () => {
  it("reads the part from the address", () => {
    expect(partOf("/settings/plan")).toBe("plan");
    expect(partOf("/settings/export")).toBe("export");
    expect(partOf("/settings")).toBeNull();
    expect(partOf("/settings/nothing")).toBeNull();
    expect(partPath("devices")).toBe("/settings/devices");
  });

  it("sends old addresses to their part", () => {
    expect(movedTo("/account", "", "")).toBe("/settings/plan");
    expect(movedTo("/account", "?email=abc", "")).toBe("/settings/plan?email=abc");
    expect(movedTo("/account", "", "#usage")).toBe("/settings/plan");
    expect(movedTo("/settings", "", "#email")).toBe("/settings/account#email");
    expect(movedTo("/settings", "", "#recipes")).toBe("/settings/recipes");
    expect(movedTo("/settings", "", "")).toBeNull();
    expect(movedTo("/settings/plan", "", "")).toBeNull();
  });
});
