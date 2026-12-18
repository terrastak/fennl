import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { database } from "../db/client";
import { setUpDatabase, signUpConfirmed } from "../test/visitor";
import { databaseStatus, saveDatabaseDay } from "./database";

// The database's size once a day (2026-12-18): growth, a forecast, its parts and the largest
// accounts, for Records › Problems.

const db = () => database(env.DB);
const DAY = 24 * 60 * 60 * 1000;
const MB = 1024 ** 2;

beforeAll(async () => {
  await setUpDatabase();
});

describe("the database's daily measure", () => {
  it("measures once a day, by part, and forecasts from a week on", async () => {
    await signUpConfirmed("database-day@example.com", "June Lee");
    const now = Date.parse("2027-03-20T01:00:00Z");
    expect(await saveDatabaseDay(db(), now)).toBe(true);
    expect(await saveDatabaseDay(db(), now + 60 * 60 * 1000)).toBe(false);

    const first = await databaseStatus(db(), now);
    expect(first.measured?.day).toBe("2027-03-20");
    expect(first.measured?.bytes).toBeGreaterThan(0);
    // The account just made is measured; nothing is forecast from one day.
    expect(first.measured?.parts.accounts).toBeGreaterThan(0);
    expect(first.forecast).toBeNull();

    // Ten days on, 10 MB larger (set directly: the test database barely grows).
    const later = now + 10 * DAY;
    await db()
      .$client.prepare(
        `insert into database_day (day, bytes, parts, largest, created_at)
         values ('2027-03-30', ?1, '{}', '[]', ?2)`,
      )
      .bind((first.measured?.bytes ?? 0) + 10 * MB, later)
      .run();
    const forecast = (await databaseStatus(db(), later)).forecast;
    expect(forecast?.spanDays).toBe(10);
    expect(forecast?.growth30).toBe(30 * MB);
    expect(forecast?.monthsLeft).toBeGreaterThan(100);
  });
});
