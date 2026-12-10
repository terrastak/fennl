import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { RECIPE_SCHEMA_VERSION, emptyRecipeContent } from "../../shared/recipe";
import type { ChangeResult, SyncChange } from "../../shared/sync";
import { database } from "../db/client";
import { adminGrant, user } from "../db/schema";
import { devOutbox } from "../email/outbox";
import {
  PASSWORD,
  householdOf,
  setUpDatabase,
  signUpConfirmed,
  visitor,
  type Visitor,
} from "../test/visitor";
import { deleteDueAccounts } from "./deletion";

// Deleting an account (H2 part 2, owner's choices 2026-12-09): the password confirms it, the
// account waits 7 days with everyone signed out, signing in keeps it, and then it's deleted
// with everything that's its own; a family's starter hands it over or ends it first.

const db = () => database(env.DB);
let counter = 0;
const email = (label: string) => `${label}-${++counter}@example.com`;
const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  await setUpDatabase();
});

async function device(v: Visitor) {
  const deviceId = crypto.randomUUID();
  expect((await v.request("/api/devices/register", { body: { deviceId } })).ok).toBe(true);
  return deviceId;
}
async function push(v: Visitor, deviceId: string, changes: SyncChange[]) {
  const res = await v.request("/api/sync/push", {
    body: { deviceId, schemaVersion: RECIPE_SCHEMA_VERSION, sentAt: Date.now(), changes },
  });
  return ((await res.json()) as { results: ChangeResult[] }).results;
}
const newRecipe = (title: string, id = crypto.randomUUID()): SyncChange => ({
  kind: "recipe",
  id,
  create: { createdAt: new Date().toISOString(), import: null },
  fields: { ...emptyRecipeContent(), title },
  changedAt: Date.now(),
});
const del = (v: Visitor, password?: string) =>
  v.request("/api/account/delete", { body: password === undefined ? {} : { password } });

async function family() {
  const brian = await signUpConfirmed(email("brian"), "Brian Keller");
  const me = (await brian.session())!.user.id;
  await db()
    .insert(adminGrant)
    .values({
      id: crypto.randomUUID(),
      householdId: await householdOf(brian),
      userId: me,
      tier: "household",
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 90 * DAY),
      createdBy: me,
      createdAt: new Date(),
    });
  const { link } = await (
    await brian.request("/api/family/invites", { body: {} })
  ).json<{ link: string }>();
  const sarah = await signUpConfirmed(email("sarah"), "Sarah Lin");
  const token = decodeURIComponent(link.split("/join/")[1] ?? "");
  expect((await sarah.request("/api/family/join", { body: { token } })).status).toBe(200);
  return { brian, sarah };
}

describe("deleting an account", () => {
  it("needs the password, waits 7 days signed out everywhere, and an email says so", async () => {
    const to = email("june");
    const june = await signUpConfirmed(to, "June Lee");
    expect((await del(june)).status).toBe(403);
    expect(await (await del(june, "not the password")).json()).toEqual({
      error: "wrong_password",
    });
    const res = await del(june, PASSWORD);
    expect(res.status).toBe(200);
    const { deleteAfter } = await res.json<{ deleteAfter: string }>();
    expect(new Date(deleteAfter).getTime() - Date.now()).toBeGreaterThan(6.9 * DAY);
    // Signed out: the same browser's session no longer works.
    expect((await june.request("/api/household")).status).toBe(401);
    const sent = devOutbox.list(to)[0]!;
    expect(sent.subject).toBe("Your Fennl account will be deleted");
    expect(sent.text).toContain("sign in to Fennl before then and nothing will be deleted");
  });

  it("is refused for a family's starter, and hides a member's stars and notes on others' recipes until they sign in again", async () => {
    const { brian, sarah } = await family();
    expect(await (await del(brian, PASSWORD)).json()).toEqual({ error: "family_starter" });

    const [brianDevice, sarahDevice] = [await device(brian), await device(sarah)];
    const soupId = crypto.randomUUID();
    expect(await push(brian, brianDevice, [newRecipe("Squash soup", soupId)])).toEqual([
      { status: "applied" },
    ]);
    const noteId = crypto.randomUUID();
    expect(
      await push(sarah, sarahDevice, [
        { kind: "opinion", recipeId: soupId, fields: { rating: 4 }, changedAt: Date.now() },
        { kind: "note", id: noteId, recipeId: soupId, text: "Lovely", changedAt: Date.now() },
      ]),
    ).toEqual([{ status: "applied" }, { status: "applied" }]);
    const shown = async () => {
      const { results } = await env.DB.prepare(
        `select (select count(*) from recipe_opinion where recipe_id = ?1 and deleted_at is null)
            as stars,
          (select count(*) from recipe_note where id = ?2 and deleted_at is null) as notes`,
      )
        .bind(soupId, noteId)
        .all<{ stars: number; notes: number }>();
      return results[0];
    };
    expect(await shown()).toEqual({ stars: 1, notes: 1 });

    const sarahEmail = (await sarah.session())!.user.email;
    expect((await del(sarah, PASSWORD)).status).toBe(200);
    expect(await shown()).toEqual({ stars: 0, notes: 0 });

    // Signing in again keeps the account, brings them back, and an email says so.
    const back = visitor();
    expect(
      (
        await back.request("/api/auth/sign-in/email", {
          body: { email: sarahEmail, password: PASSWORD },
        })
      ).status,
    ).toBe(200);
    expect(await shown()).toEqual({ stars: 1, notes: 1 });
    const person = await db().select().from(user).where(eq(user.email, sarahEmail)).get();
    expect(person?.deleteAfter).toBeNull();
    expect(devOutbox.list(sarahEmail)[0]!.subject).toBe("Your Fennl account won't be deleted");
  });

  it("after 7 days, deletes the account and everything that's its own, out of its family", async () => {
    const { brian, sarah } = await family();
    const sarahId = (await sarah.session())!.user.id;
    const sarahDevice = await device(sarah);
    expect(await push(sarah, sarahDevice, [newRecipe("Pear tart")])).toEqual([
      { status: "applied" },
    ]);
    await sarah.request("/api/saved-searches", { body: { name: "Quick", query: "time=30" } });
    await env.IMAGES.put(`${sarahId}/photo-hash`, "photo");
    await env.IMAGES.put(`shared-files/${sarahId}/file`, "file");

    expect((await del(sarah, PASSWORD)).status).toBe(200);
    // Not yet: still waiting.
    expect(await deleteDueAccounts(env, db())).toBe(0);
    // (June, from the first test, is due too.)
    expect(await deleteDueAccounts(env, db(), new Date(Date.now() + 8 * DAY))).toBeGreaterThan(0);

    expect(await db().select().from(user).where(eq(user.id, sarahId)).get()).toBeUndefined();
    expect(await env.IMAGES.get(`${sarahId}/photo-hash`)).toBeNull();
    expect(await env.IMAGES.get(`shared-files/${sarahId}/file`)).toBeNull();
    // Nothing anywhere still names the account, apart from the records kept on purpose.
    const KEPT = new Set(["admin_audit_log", "ai_usage", "ai_outcome", "problem"]);
    const { results: tables } = await env.DB.prepare(
      `select name from sqlite_master where type = 'table' and name not like '\\_%' escape '\\'
        and name not like 'sqlite%' and name not like 'd1_%'`,
    ).all<{ name: string }>();
    const left: string[] = [];
    for (const { name } of tables) {
      if (KEPT.has(name)) continue;
      const { results: columns } = await env.DB.prepare(`pragma table_info(${name})`).all<{
        name: string;
      }>();
      for (const { name: column } of columns) {
        if (!/(^|_)user_id$/.test(column) && column !== "id") continue;
        const { results } = await env.DB.prepare(
          `select count(*) as n from ${name} where ${column} = ?1`,
        )
          .bind(sarahId)
          .all<{ n: number }>();
        if ((results[0]?.n ?? 0) > 0) left.push(`${name}.${column}`);
      }
    }
    expect(left).toEqual([]);
    // The family carries on without them.
    const view = await (
      await brian.request("/api/family")
    ).json<{
      family: { members: { name: string }[] } | null;
    }>();
    expect(view.family?.members.map((m) => m.name)).toEqual(["Brian Keller"]);
  });
});
