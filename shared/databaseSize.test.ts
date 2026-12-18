import { describe, expect, it } from "vitest";
import { databaseForecast, partOf } from "./databaseSize";

const MB = 1024 ** 2;
const GB = 1024 ** 3;

describe("the database's forecast", () => {
  it("needs a week of measures", () => {
    expect(databaseForecast([], 10 * GB)).toBeNull();
    expect(
      databaseForecast(
        [
          { day: "2026-12-10", bytes: 10 * MB },
          { day: "2026-12-14", bytes: 20 * MB },
        ],
        10 * GB,
      ),
    ).toBeNull();
  });

  it("works out 30 days' growth and the months left at that pace", () => {
    const forecast = databaseForecast(
      [
        { day: "2026-12-31", bytes: 400 * MB },
        { day: "2026-12-01", bytes: 100 * MB },
        // More than 30 days before the newest: not used.
        { day: "2026-11-01", bytes: 1 * MB },
      ],
      10 * GB,
    );
    expect(forecast?.spanDays).toBe(30);
    expect(forecast?.growth30).toBe(300 * MB);
    // What's left, at 10 MB a day.
    expect(forecast?.monthsLeft).toBeCloseTo((10 * GB - 400 * MB) / (10 * MB) / 30.44, 5);
  });

  it("has no months left to say while it isn't growing", () => {
    const forecast = databaseForecast(
      [
        { day: "2026-12-01", bytes: 50 * MB },
        { day: "2026-12-11", bytes: 45 * MB },
      ],
      10 * GB,
    );
    expect(forecast).toEqual({ growth30: -15 * MB, monthsLeft: null, spanDays: 10 });
  });
});

describe("the database's parts", () => {
  it("groups tables, anything new as everything else", () => {
    expect(partOf("recipe")).toBe("recipes");
    expect(partOf("recipe_version")).toBe("history");
    expect(partOf("recipe_draft")).toBe("drafts");
    expect(partOf("session")).toBe("accounts");
    expect(partOf("email_message")).toBe("records");
    expect(partOf("something_new")).toBe("other");
  });
});
