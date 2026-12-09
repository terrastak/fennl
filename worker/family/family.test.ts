import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Entitlements } from "../../shared/entitlements";
import type { FamilyView, JoinPreview } from "../../shared/family";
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
