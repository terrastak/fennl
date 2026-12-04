import { describe, expect, it } from "vitest";
import { nudgeStep, shortDuration } from "./clock";

describe("the timer clock (U38)", () => {
  it("moves a minute at a time, or five once it's an hour or more", () => {
    expect(nudgeStep(25 * 60, true)).toBe(60);
    expect(nudgeStep(59 * 60, true)).toBe(60);
    expect(nudgeStep(3600, true)).toBe(300);
    expect(nudgeStep(3600, false)).toBe(60);
    expect(nudgeStep(3660, false)).toBe(300);
  });

  it("writes a suggested time shortly", () => {
    expect(shortDuration(1500)).toBe("25 min");
    expect(shortDuration(7200)).toBe("2 hr");
    expect(shortDuration(9000)).toBe("2 hr 30 min");
    expect(shortDuration(45)).toBe("45 sec");
  });
});
