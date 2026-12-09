import { describe, expect, it } from "vitest";
import { keptCopies, nightStart } from "./backups";

const DAY = 24 * 60 * 60 * 1000;
const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 9, 17);

describe("which copies are kept", () => {
  it("keeps 30 days of copies, then the account as it was on each month's 1st, for a year", () => {
    const now = at(2030, 6, 15);
    const nightly = Array.from({ length: 500 }, (_, i) => now - i * DAY);
    const kept = [...keptCopies(nightly, now)].sort((a, b) => b - a);
    // 30 days (June 1st's copy, May 31st, among them), then 11 more months' 1sts.
    expect(kept.filter((t) => t > now - 30 * DAY)).toHaveLength(30);
    const monthly = kept.filter((t) => t <= now - 30 * DAY).map((t) => new Date(t).toISOString());
    expect(monthly[0]).toBe("2030-04-30T09:17:00.000Z");
    expect(monthly).toHaveLength(11);
    expect(monthly.at(-1)).toBe("2029-06-30T09:17:00.000Z");
  });

  it("an account that hasn't changed in years keeps its newest copy", () => {
    const now = at(2030, 6, 15);
    const old = at(2026, 1, 5);
    expect([...keptCopies([old - DAY, old], now)]).toEqual([old]);
    expect(keptCopies([], now).size).toBe(0);
  });

  it("nights start at 9:00 UTC", () => {
    expect(new Date(nightStart(Date.UTC(2030, 0, 2, 8))).toISOString()).toBe(
      "2030-01-01T09:00:00.000Z",
    );
    expect(new Date(nightStart(Date.UTC(2030, 0, 2, 9))).toISOString()).toBe(
      "2030-01-02T09:00:00.000Z",
    );
  });
});
