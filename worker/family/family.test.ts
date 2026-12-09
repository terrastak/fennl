import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Entitlements } from "../../shared/entitlements";
import type { FamilyView, JoinPreview } from "../../shared/family";
import { RECIPE_SCHEMA_VERSION, emptyRecipeContent } from "../../shared/recipe";
import type { ChangeResult, PullResponse, SyncChange } from "../../shared/sync";
import { database } from "../db/client";
import { adminGrant, familyInvite } from "../db/schema";
import { devOutbox } from "../email/outbox";
import { writeSetting } from "../settings/settings";
import {
  PASSWORD,
  householdOf,
  linkInLatestEmail,
  overrideLimit,
  setUpDatabase,
  signUpConfirmed,
  visitor,
  type Visitor,
} from "../test/visitor";

// Families (G1, owner's choices 2026-12-09): starting one with the first invite, invites by
// email or link, joining, and Premium from the starter.

const db = () => database(env.DB);
let counter = 0;
const email = (label: string) => `${label}-${++counter}@example.com`;
const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  await setUpDatabase();
});

/** Family Premium for the person's own household, as Extend Premium in the admin console gives. */
async function giveFamilyPremium(v: Visitor) {
  const me = (await v.session())!.user.id;
  await db()
    .insert(adminGrant)
    .values({
      id: crypto.randomUUID(),
      householdId: await householdOf(v),
      userId: me,
      tier: "household",
      startsAt: new Date(Date.now() - DAY),
      endsAt: new Date(Date.now() + 90 * DAY),
      createdBy: me,
      createdAt: new Date(),
    });
}

const view = async (v: Visitor) => (await v.request("/api/family")).json<FamilyView>();
const invite = (v: Visitor, to = "") =>
  v.request("/api/family/invites", { body: to ? { email: to } : {} });
const tokenOf = (link: string) => decodeURIComponent(link.split("/join/")[1] ?? "");
const join = (v: Visitor, token: string) => v.request("/api/family/join", { body: { token } });

async function starter(name = "Brian Keller") {
  const v = await signUpConfirmed(email("starter"), name);
  await giveFamilyPremium(v);
  return v;
}

describe("starting a family", () => {
  it("is only for someone with Family Premium; the first invite makes the family", async () => {
    const plain = await signUpConfirmed(email("plain"), "Pat Free");
    expect(await view(plain)).toEqual({ family: null, canStart: false });
    expect((await invite(plain, "x@example.com")).status).toBe(403);

    const brian = await starter();
    expect(await view(brian)).toEqual({ family: null, canStart: true });
    const to = email("sarah");
    const res = await invite(brian, to);
    expect(res.status).toBe(201);
    const sent = await res.json<{ link: string; emailed: boolean; expiresAt: number }>();
    expect(sent.emailed).toBe(true);
    expect(sent.link).toMatch(/\/join\//);
    expect(sent.expiresAt - Date.now()).toBeGreaterThan(6.9 * DAY);
    // The email carries the same kind of Join link.
    expect(linkInLatestEmail(to)).toMatch(/^\/join\//);
    expect(devOutbox.list(to)[0]!.subject).toBe("Brian invited you to their family on Fennl");

    const now = await view(brian);
    expect(now.canStart).toBe(false);
    expect(now.family?.members).toEqual([
      expect.objectContaining({ name: "Brian Keller", isYou: true, isStarter: true }),
    ]);
    expect(now.family?.invites).toEqual([expect.objectContaining({ email: to })]);
    expect(now.family?.maxMembers).toBe(4);
    // Brian now works in the family, which has his Family Premium.
    const plan = await (await brian.request("/api/entitlements")).json<Entitlements>();
    expect(plan.tier).toBe("household");
  });
});

describe("joining", () => {
  it("shows who invited them, then puts them in the family with its Premium", async () => {
    const brian = await starter();
    const { link } = await (await invite(brian)).json<{ link: string }>();
    const token = tokenOf(link);

    const preview = await (
      await visitor().request(`/api/family/join/${token}`)
    ).json<JoinPreview>();
    expect(preview).toEqual({
      state: "valid",
      inviterName: "Brian Keller",
      memberNames: ["Brian Keller"],
    });

    const sarah = await signUpConfirmed(email("sarah"), "Sarah Lin");
    const own = await householdOf(sarah);
    const res = await join(sarah, token);
    expect(res.status).toBe(200);
    const { householdId } = await res.json<{ householdId: string }>();
    expect(householdId).not.toBe(own);
    expect(await householdOf(sarah)).toBe(householdId);
    expect(await householdOf(brian)).toBe(householdId);

    const plan = await (await sarah.request("/api/entitlements")).json<Entitlements>();
    expect(plan.tier).toBe("household");
    const seen = await view(sarah);
    expect(seen.family?.members.map((m) => [m.name, m.isStarter])).toEqual([
      ["Brian Keller", true],
      ["Sarah Lin", false],
    ]);
    // Only the starter sees waiting invites, and only the starter invites.
    expect(seen.family?.invites).toEqual([]);
    expect((await invite(sarah, "x@example.com")).status).toBe(403);

    // A link works once.
    const again = await signUpConfirmed(email("jamie"), "Jamie Fox");
    expect(await (await join(again, token)).json()).toEqual({ error: "used" });
    expect(await (await join(sarah, token)).json()).toEqual({ error: "used" });
  });

  it("refuses cancelled, expired and unknown links, and a full family", async () => {
    const brian = await starter();
    const first = await (await invite(brian)).json<{ id: string; link: string }>();
    // The family is made with its first invite; an admin's limit exception is the family's own.
    await overrideLimit(brian, "max_members", 2);
    // One member plus one invite waiting: full.
    expect((await invite(brian)).status).toBe(409);
    expect(
      (await brian.request(`/api/family/invites/${first.id}/cancel`, { body: {} })).status,
    ).toBe(204);
    const sarah = await signUpConfirmed(email("sarah"), "Sarah Lin");
    expect(await (await join(sarah, tokenOf(first.link))).json()).toEqual({ error: "cancelled" });
    expect(await (await join(sarah, "nonsense")).json()).toEqual({ error: "not_found" });

    const second = await (await invite(brian)).json<{ id: string; link: string }>();
    await db()
      .update(familyInvite)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(familyInvite.id, second.id));
    expect(await (await join(sarah, tokenOf(second.link))).json()).toEqual({ error: "expired" });
    // "Send again" gives a fresh link that works.
    const renewed = await (
      await brian.request(`/api/family/invites/${second.id}/renew`, { body: {} })
    ).json<{ link: string }>();
    expect(renewed.link).not.toBe(second.link);
    expect((await join(sarah, tokenOf(renewed.link))).status).toBe(200);

    // Now two people: no room for a third.
    const third = await (await invite(brian)).json<{ error?: string }>();
    expect(third.error).toBe("family_full");
  });

  it("refuses someone already in another family", async () => {
    const brian = await starter();
    const dana = await starter("Dana Ortiz");
    await invite(dana);
    const { link } = await (await invite(brian)).json<{ link: string }>();
    expect(await (await join(dana, tokenOf(link))).json()).toEqual({ error: "already_in_family" });
  });
});

describe("signing up from an invite", () => {
  it("lets someone with no account make one while sign-up is invite-only", async () => {
    const brian = await starter();
    const { link } = await (await invite(brian)).json<{ link: string }>();
    await writeSetting(db(), "sign_up_requires_code", true, null);
    try {
      const newcomer = visitor();
      const to = email("new");
      const refused = await newcomer.request("/api/auth/sign-up/email", {
        body: { name: "Robin Hale", email: to, password: PASSWORD, callbackURL: "/" },
      });
      expect(refused.status).toBe(400);
      expect(
        (await newcomer.request("/api/sign-up/family-invite", { body: { token: "nope" } })).status,
      ).toBe(400);
      expect(
        (await newcomer.request("/api/sign-up/family-invite", { body: { token: tokenOf(link) } }))
          .status,
      ).toBe(200);
      const res = await newcomer.request("/api/auth/sign-up/email", {
        body: { name: "Robin Hale", email: to, password: PASSWORD, callbackURL: "/" },
      });
      expect(res.status).toBe(200);
    } finally {
      await writeSetting(db(), "sign_up_requires_code", false, null);
    }
  });
});

describe("leaving, removing, handing over and ending (G1 part 4)", () => {
  async function device(v: Visitor) {
    const deviceId = crypto.randomUUID();
    const res = await v.request("/api/devices/register", { body: { deviceId } });
    expect(res.ok).toBe(true);
    return deviceId;
  }
  async function push(v: Visitor, deviceId: string, changes: SyncChange[]) {
    const res = await v.request("/api/sync/push", {
      body: { deviceId, schemaVersion: RECIPE_SCHEMA_VERSION, sentAt: Date.now(), changes },
    });
    return ((await res.json()) as { results: ChangeResult[] }).results;
  }
  const newRecipe = (title: string): SyncChange => ({
    kind: "recipe",
    id: crypto.randomUUID(),
    create: { createdAt: new Date().toISOString(), import: null },
    fields: { ...emptyRecipeContent(), title },
    changedAt: Date.now(),
  });
  async function membersSeen(v: Visitor, deviceId: string) {
    const query = new URLSearchParams({
      deviceId,
      schemaVersion: String(RECIPE_SCHEMA_VERSION),
      since: "",
    });
    const body = (await (await v.request(`/api/sync/pull?${query}`)).json()) as PullResponse;
    return body.members.map((m) => m.name);
  }
  async function joined(brian: Visitor, name: string) {
    const { link } = await (await invite(brian)).json<{ link: string }>();
    const v = await signUpConfirmed(email(name.split(" ")[0]!.toLowerCase()), name);
    expect((await join(v, tokenOf(link))).status).toBe(200);
    return v;
  }

  it("someone leaves with their recipes, can't edit the family's after, and can join again", async () => {
    const brian = await starter();
    const sarah = await joined(brian, "Sarah Lin");
    const own = (await sarah.session())!.user.id;
    const [brianDevice, sarahDevice] = [await device(brian), await device(sarah)];
    const soup = newRecipe("Squash soup");
    expect(await push(sarah, sarahDevice, [soup])).toEqual([{ status: "applied" }]);
    const seen = await view(sarah);
    expect(seen.family?.members.find((m) => m.isYou)?.recipes).toBe(1);
    expect(seen.family?.ownPremium).toBeNull();

    // The starter hands it over or ends it instead.
    expect(await (await brian.request("/api/family/leave", { body: {} })).json()).toEqual({
      error: "starter_cant_leave",
    });
    expect((await sarah.request("/api/family/leave", { body: {} })).status).toBe(204);
    expect((await view(sarah)).family).toBeNull();
    expect(await membersSeen(brian, brianDevice)).toEqual(["Brian Keller"]);
    expect(await membersSeen(sarah, sarahDevice)).toEqual(["Sarah Lin"]);
    // Brian's device can no longer change Sarah's recipe.
    const edit: SyncChange = {
      kind: "recipe",
      id: (soup as { id: string }).id,
      fields: { title: "Brian's soup" },
      changedAt: Date.now(),
    };
    expect((await push(brian, brianDevice, [edit]))[0]).toMatchObject({ status: "rejected" });

    // Invited again, her recipes are the family's again.
    const { link } = await (await invite(brian)).json<{ link: string }>();
    expect((await join(sarah, tokenOf(link))).status).toBe(200);
    expect(await membersSeen(brian, brianDevice)).toEqual(["Brian Keller", "Sarah Lin"]);
    expect((await sarah.session())!.user.id).toBe(own);
  });

  it("the starter removes someone, who gets an email", async () => {
    const brian = await starter();
    const sarah = await joined(brian, "Sarah Lin");
    const sarahId = (await sarah.session())!.user.id;
    const to = (await sarah.session())!.user.email;
    // Only the starter removes.
    const brianId = (await brian.session())!.user.id;
    expect(
      (await sarah.request(`/api/family/members/${brianId}/remove`, { body: {} })).status,
    ).toBe(403);
    expect(
      (await brian.request(`/api/family/members/${sarahId}/remove`, { body: {} })).status,
    ).toBe(204);
    expect((await view(sarah)).family).toBeNull();
    const sent = devOutbox.list(to)[0]!;
    expect(sent.subject).toBe("Brian removed you from their family on Fennl");
    expect(sent.text).toContain("with the 0 recipes you added");
    expect(sent.text).toContain("You're on Fennl Free now.");
  });

  it("hands the family over, keeping its Premium; the new starter ends it and everyone is emailed", async () => {
    const brian = await starter();
    const sarah = await joined(brian, "Sarah Lin");
    const jamie = await joined(brian, "Jamie Fox");
    const sarahId = (await sarah.session())!.user.id;
    const hand = await brian.request("/api/family/hand-over", {
      body: { to: sarahId, leave: false },
    });
    expect(hand.status).toBe(204);
    const seen = await view(brian);
    expect(seen.family?.members.find((m) => m.isStarter)?.name).toBe("Sarah Lin");
    expect(devOutbox.list((await sarah.session())!.user.email)[0]!.subject).toBe(
      "Brian handed you their family on Fennl",
    );
    const plan = await (await jamie.request("/api/entitlements")).json<Entitlements>();
    expect(plan.tier).toBe("household");

    // Brian can leave now; Sarah ends it.
    expect((await brian.request("/api/family/end", { body: {} })).status).toBe(403);
    const pending = await (await invite(sarah, email("alex"))).json<{ link: string }>();
    expect((await sarah.request("/api/family/end", { body: {} })).status).toBe(204);
    for (const v of [brian, sarah, jamie]) expect((await view(v)).family).toBeNull();
    const jamieMail = devOutbox.list((await jamie.session())!.user.email)[0]!;
    expect(jamieMail.subject).toBe("Sarah ended your family on Fennl");
    expect(jamieMail.text).toContain("You're on Fennl Free now.");
    const brianMail = devOutbox.list((await brian.session())!.user.email)[0]!;
    expect(brianMail.subject).toBe("Sarah ended your family on Fennl");
    expect(brianMail.text).toContain("Your own Premium is yours again, until");
    // Its waiting invite no longer works.
    const preview = await (
      await visitor().request(`/api/family/join/${tokenOf(pending.link)}`)
    ).json<JoinPreview>();
    expect(preview.state).toBe("cancelled");
  });
});
