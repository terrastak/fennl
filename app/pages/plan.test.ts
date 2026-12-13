import { describe, expect, it } from "vitest";
import type { Entitlements } from "../../shared/entitlements";
import { familyLine, formatBytes, planName, planStatus } from "./plan";

const MB = 1024 * 1024;

const FREE: Entitlements = {
  tier: "free",
  source: "free",
  trialing: false,
  past_due: false,
  ends_at: null,
  max_members: 1,
  max_recipes: 100,
  max_text_bytes: 3 * MB,
  max_recipe_bytes: 256 * 1024,
  max_devices: 1,
  image_quota_bytes: 0,
  image_quota_count: 0,
  image_max_file_bytes: 0,
  image_uploads_per_minute: 0,
  image_uploads_per_day: 0,
  image_upload_bytes_per_minute: 0,
  max_photos_per_recipe: 0,
  structured_imports_per_day: null,
  ai_imports_per_month: 0,
  ai_cost_cents_per_month: 0,
  images_enabled: false,
  offline_enabled: false,
  history_enabled: false,
  import_structured_enabled: true,
  import_ai_enabled: false,
};

const HOUSEHOLD: Entitlements = {
  ...FREE,
  tier: "household",
  source: "promo_code",
  ends_at: "2027-01-05T12:00:00.000Z",
  max_members: 2,
  max_recipes: null,
  max_text_bytes: 100 * MB,
  max_devices: 10,
  image_quota_bytes: 4096 * MB,
  images_enabled: true,
  import_ai_enabled: true,
};

describe("plan display", () => {
  it("formats sizes the way people say them", () => {
    expect(formatBytes(3 * MB)).toBe("3 MB");
    expect(formatBytes(256 * 1024)).toBe("256 KB");
    expect(formatBytes(4096 * MB)).toBe("4 GB");
    expect(formatBytes(1.5 * MB)).toBe("1.5 MB");
  });

  it("describes Free", () => {
    expect(planName(FREE)).toBe("Free");
    expect(planStatus(FREE)).toBeNull();
  });

  it("describes Premium from a code", () => {
    expect(planName(HOUSEHOLD)).toBe("Premium Family");
    expect(planStatus(HOUSEHOLD)).toMatch(
      /^Included with your code until .*2027\. After that you're on Free: your recipes stay, and photos are kept for 90 days\.$/,
    );
    expect(planStatus({ ...HOUSEHOLD, ends_at: null })).toBe(
      "Included with your code, with no end date.",
    );
    expect(planStatus({ ...HOUSEHOLD, source: "subscription" })).toMatch(
      /^Premium until .*2027, then Free: your recipes stay, and photos are kept for 90 days\.$/,
    );
  });

  it("names trials and paid plans, and explains a failed payment", () => {
    expect(planName({ ...HOUSEHOLD, source: "subscription", trialing: true })).toBe(
      "Premium Family (trial)",
    );
    expect(planName({ ...HOUSEHOLD, tier: "individual", source: "subscription" })).toBe(
      "Premium Individual",
    );
    expect(planStatus({ ...HOUSEHOLD, source: "subscription", past_due: true })).toMatch(
      /didn't go through/,
    );
  });

  it("names the Family and who's in it (U37)", () => {
    const you = { name: "June", isYou: true };
    expect(familyLine({ name: "June’s kitchen", members: [you] })).toBe(
      "June’s kitchen · Just you",
    );
    expect(
      familyLine({ name: "June’s kitchen", members: [you, { name: "Sam", isYou: false }] }),
    ).toBe("June’s kitchen · You and Sam");
    expect(
      familyLine({
        name: "Home",
        members: [you, { name: "Sam", isYou: false }, { name: "Ada", isYou: false }],
      }),
    ).toBe("Home · You, Sam and Ada");
  });
});
