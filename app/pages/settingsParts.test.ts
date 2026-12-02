import { describe, expect, it } from "vitest";
import { partOf, partPath } from "./settingsParts";

describe("Settings' parts (U37)", () => {
  it("reads the part from the address", () => {
    expect(partOf("/settings/plan")).toBe("plan");
    expect(partOf("/settings/export")).toBe("export");
    expect(partOf("/settings")).toBeNull();
    expect(partOf("/settings/nothing")).toBeNull();
    expect(partPath("devices")).toBe("/settings/devices");
  });
});
