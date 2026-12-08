import { describe, expect, it } from "vitest";
import { clockText, durationText, stepTimes, timerName } from "./cook";

// Phase F5: cook mode. The ingredients each step uses are tested in stepIngredients.test.ts.

describe("the times a step gives", () => {
  const times = (text: string) => stepTimes(text).map((t) => [t.text, t.seconds]);

  it("reads minutes, hours, seconds, ranges and words", () => {
    expect(times("Bake 25 to 30 minutes, until golden.")).toEqual([["25 to 30 minutes", 1500]]);
    expect(times("Simmer for 1 hour 15 minutes.")).toEqual([["1 hour 15 minutes", 4500]]);
    expect(times("Cover and simmer about 1½ hours. Rest 10 min.")).toEqual([
      ["1½ hours", 5400],
      ["10 min", 600],
    ]);
    expect(times("Stir for 30 seconds, then an hour more.")).toEqual([
      ["30 seconds", 30],
      ["an hour", 3600],
    ]);
    expect(times("Flip after 2 minutes, then cook 1 minute more.")).toEqual([
      ["2 minutes", 120],
      ["1 minute", 60],
    ]);
  });

  it("knows a range's other end, for a timer of either", () => {
    expect(stepTimes("Bake for 9-11 minutes.")[0]).toMatchObject({ seconds: 540, upTo: 660 });
    expect(stepTimes("Bake 25 to 30 minutes.")[0]).toMatchObject({ seconds: 1500, upTo: 1800 });
    expect(stepTimes("Simmer for 1 hour 15 minutes.")[0]?.upTo).toBeUndefined();
  });

  it("names a timer from its step, shortly", () => {
    const name = (text: string, i = 0) => timerName(text, stepTimes(text)[i]!);
    expect(name("Bake for 9-11 minutes.")).toBe("Bake");
    expect(name("Bake 25 to 30 minutes or until golden.")).toBe("Bake until golden");
    // Only what it's for (U38).
    expect(name("Add 2 cups water and simmer for 18 minutes, then rest 5 minutes.")).toBe("Simmer");
    expect(name("Add 2 cups water and simmer for 18 minutes, then rest 5 minutes.", 1)).toBe(
      "Rest",
    );
    expect(name("Preheat the oven. Bake about 25 minutes.")).toBe("Bake");
    expect(name("Let rise until doubled, about 1 hour.")).toBe("Rise until doubled");
    expect(name("15 minutes")).toBe("15 minutes");
    // A time in brackets after another takes that one's name, not "(" (2026-12-08).
    expect(
      name(
        "Bake ham until it registers 100 degrees, 1 to 1 1/2 hours (about 10 minutes per pound).",
        1,
      ),
    ).toBe("Bake until 100°");
    // What it cooks, when the step put it in just before (2026-12-08).
    expect(name("Add beef and brown, about 10 minutes, stirring occasionally.")).toBe(
      "Brown the beef",
    );
  });

  it("ignores what isn't a time", () => {
    expect(times("Heat to 350°F in a 9x13-inch pan with 2 eggs.")).toEqual([]);
    // "a second pan" is the next one; "2/12 hours" is a slip, not ten minutes.
    expect(times("Line a second pan with liners.")).toEqual([]);
    expect(times("Bake for 2 to 2/12 hours.")).toEqual([]);
    expect(times("Add half the flour, then a few minutes later the rest.")).toEqual([]);
  });

  it("reads the ways recipes write times (U28)", () => {
    const one = (text: string) => {
      const t = stepTimes(text);
      expect(t, text).toHaveLength(1);
      return [t[0]?.text, t[0]?.seconds, t[0]?.upTo];
    };
    expect(one("Simmer for half an hour.")).toEqual(["half an hour", 1800, undefined]);
    expect(one("Rest a half hour.")).toEqual(["a half hour", 1800, undefined]);
    expect(one("Roast for an hour and a half.")).toEqual(["an hour and a half", 5400, undefined]);
    expect(one("Simmer two and a half hours.")).toEqual(["two and a half hours", 9000, undefined]);
    expect(one("Bake for 1.5 hours.")).toEqual(["1.5 hours", 5400, undefined]);
    expect(one("Bake 1-1/2 hours.")).toEqual(["1-1/2 hours", 5400, undefined]);
    expect(one("Bake 1 hour, 15 minutes.")).toEqual(["1 hour, 15 minutes", 4500, undefined]);
    expect(one("Roast 1 hr. 15 min., basting.")).toEqual(["1 hr. 15 min", 4500, undefined]);
    expect(one("Bake 1h30.")).toEqual(["1h30", 5400, undefined]);
    expect(one("Cook for 1h 30m.")).toEqual(["1h 30m", 5400, undefined]);
    expect(one("Bake 1 h 30 min.")).toEqual(["1 h 30 min", 5400, undefined]);
    expect(one("Proof 45 minutes to 1 hour.")).toEqual(["45 minutes to 1 hour", 2700, 3600]);
    expect(one("Microwave 30 seconds to 1 minute.")).toEqual(["30 seconds to 1 minute", 30, 60]);
    expect(one("Cook a minute or two.")).toEqual(["a minute or two", 60, 120]);
    expect(one("Cook 3 to 4 more minutes.")).toEqual(["3 to 4 more minutes", 180, 240]);
    expect(one("Cook another minute.")).toEqual(["another minute", 60, undefined]);
    expect(one("Cook a couple of minutes.")).toEqual(["a couple of minutes", 120, undefined]);
    expect(one("Bake for twenty-five minutes.")).toEqual(["twenty-five minutes", 1500, undefined]);
    expect(one("Cook for eight minutes.")).toEqual(["eight minutes", 480, undefined]);
    // A sentence's end isn't a join: two times.
    expect(times("Bake 1 hour. 15 minutes before serving, glaze.")).toEqual([
      ["1 hour", 3600],
      ["15 minutes", 900],
    ]);
  });

  it("writes a timer's time", () => {
    expect(clockText(1500)).toBe("25:00");
    expect(clockText(59.2)).toBe("1:00");
    expect(clockText(4500)).toBe("1:15:00");
    expect(clockText(-3)).toBe("0:00");
    expect(durationText(4500)).toBe("1 hour 15 minutes");
    expect(durationText(30)).toBe("30 seconds");
  });
});

describe("times the review of U28 found (2026-11-29)", () => {
  const times = (text: string) =>
    stepTimes(text).map((t) => [t.text, t.seconds, t.upTo ?? null] as const);

  it("reads a quarter and three quarters of an hour", () => {
    expect(times("Bake a quarter of an hour.")).toEqual([["a quarter of an hour", 900, null]]);
    expect(times("Bake three-quarters of an hour.")).toEqual([
      ["three-quarters of an hour", 2700, null],
    ]);
    expect(times("Rest for a quarter hour.")).toEqual([["a quarter hour", 900, null]]);
  });

  it("reads a second choice in brackets as a range", () => {
    expect(times("Bake for 30 (or 35) minutes.")).toEqual([["30 (or 35) minutes", 1800, 2100]]);
  });

  it("gives no timer for a time with no unit", () => {
    expect(times("Bake at 350 for 30.")).toEqual([]);
  });
});
