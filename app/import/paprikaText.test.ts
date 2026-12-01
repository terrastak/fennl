import { describe, expect, it } from "vitest";
import type { PaprikaProgress } from "./paprikaImport";
import { timeLeft } from "./paprikaText";

const at = (
  stage: PaprikaProgress["stage"],
  recipes: [number, number],
  photos: [number, number],
): PaprikaProgress => ({
  stage,
  recipes: { done: recipes[0], total: recipes[1] },
  photos: { done: photos[0], total: photos[1] },
  note: null,
});

describe("time left (U30)", () => {
  it("goes by the pace of the stage under way, once there's enough to go on", () => {
    // The recipes take seconds: nothing said about them.
    expect(timeLeft(at("recipes", [400, 827], [0, 850]), 4000)).toBe("");
    // The photos: 100 of 850 in 10 seconds is about 75 seconds more.
    expect(timeLeft(at("photos", [827, 827], [100, 850]), 10_000)).toBe("About a minute left");
    expect(timeLeft(at("photos", [827, 827], [100, 850]), 60_000)).toBe("About 8 minutes left");
    expect(timeLeft(at("photos", [827, 827], [800, 850]), 30_000)).toBe("A few seconds left");
    // Too early to tell.
    expect(timeLeft(at("photos", [827, 827], [10, 850]), 10_000)).toBe("");
    // The last step says what it's doing (U32), never just "Almost done".
    expect(timeLeft(at("finishing", [827, 827], [800, 850]), 10_000)).toBe(
      "Saving the last ones to your account…",
    );
    expect(timeLeft(at("finishing", [827, 827], [850, 850]), 10_000)).toBe(
      "Checking everything arrived…",
    );
  });
});
