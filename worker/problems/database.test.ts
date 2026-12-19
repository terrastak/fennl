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

  it("watches version history near its limit and tells the owner once a recipe is close", async () => {
    const june = await signUpConfirmed("history-watch@example.com", "Ann Watch");
    const userId = (await june.session())!.user.id;
    const now = Date.parse("2027-04-20T01:00:00Z");
    const recipeId = crypto.randomUUID();
    await db()
      .$client.prepare(
        `insert into recipe (id, owner_user_id, title, description, ingredients, directions, times,
           servings, source, notes, field_times, created_at, updated_at, server_seq)
         values (?1, ?2, 'Stew', '', '[]', '[]', '{}', '{}', '{}', '', '{}', ?3, ?3, 1)`,
      )
      .bind(recipeId, userId, now - 100 * DAY)
      .run();
    // 45 versions, 9 of them in the last 90 days: one every 10 days, so full in about 50.
    const versions = Array.from({ length: 45 }, (_, i) =>
      db()
        .$client.prepare(
          `insert into recipe_version (id, recipe_id, owner_user_id, snapshot, reason,
             author_user_id, created_at) values (?1, ?2, ?3, '{}', 'edit', ?3, ?4)`,
        )
        .bind(crypto.randomUUID(), recipeId, userId, now - (i < 9 ? i + 1 : 95 + i) * DAY),
    );
    await db().$client.batch(versions);
    expect(await saveDatabaseDay(db(), now)).toBe(true);
    const history = (await databaseStatus(db(), now)).history;
    expect(history).toMatchObject({ full: 0, near: 1, within30: 0, within365: 1 });
    expect(history?.people).toEqual([
      {
        userId,
        full: 0,
        near: 1,
        soonest: "2027-06-09",
        name: "Ann Watch",
        email: "history-watch@example.com",
      },
    ]);
    // Not within a month yet: nothing for the owner.
    const noted = () =>
      db()
        .$client.prepare(`select title from problem where fingerprint = ?1`)
        .bind(`limits-history-${userId}`)
        .first<{ title: string }>();
    expect(await noted()).toBeNull();
    // Full: the owner hears about it.
    await db()
      .$client.prepare(`update recipe set history_trimmed_at = ?2 where id = ?1`)
      .bind(recipeId, now)
      .run();
    expect(await saveDatabaseDay(db(), now + DAY)).toBe(true);
    expect((await noted())?.title).toBe("Ann Watch’s recipe history is full");
  });
});
