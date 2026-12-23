import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_PRINT } from "../../shared/print";
import { quick } from "../../shared/quickSearches";
import { database } from "../db/client";
import { organization, session, user } from "../db/schema";
import { signUp, signUpConfirmed, visitor, setUpDatabase } from "../test/visitor";
import { ensurePersonalHousehold, householdName, personalSlug } from "./household";

const db = () => database(env.DB);

beforeAll(async () => {
  await setUpDatabase();
});

interface Summary {
  id: string;
  name: string;
  role: string;
  members: { name: string; isYou: boolean }[];
}

async function household(v: Awaited<ReturnType<typeof signUpConfirmed>>) {
  const res = await v.request("/api/household");
  expect(res.status).toBe(200);
  return (await res.json()) as Summary;
}

describe("personal household", () => {
  it("is created on the first sign-in and is the session's active household", async () => {
    const v = await signUpConfirmed("june.household@example.com", "June Lee");
    const summary = await household(v);
    expect(summary).toMatchObject({
      name: "June's kitchen",
      role: "owner",
      members: [{ name: "June Lee", isYou: true }],
    });
    expect((await v.session())?.session.activeOrganizationId).toBe(summary.id);
  });

  it("isn't created for an address that was never confirmed", async () => {
    const v = await signUp("never.confirmed@example.com");
    expect(await v.session()).toBeNull();
    const row = await db()
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, "never.confirmed@example.com"))
      .get();
    const org = await db()
      .select()
      .from(organization)
      .where(eq(organization.slug, personalSlug(row!.id)))
      .get();
    expect(org).toBeUndefined();
  });

  it("is named after the person's first name", () => {
    expect(householdName("June Lee")).toBe("June's kitchen");
    expect(householdName("  Nana  ")).toBe("Nana's kitchen");
    expect(householdName("")).toBe("My kitchen");
  });

  it("is only ever created once, even when two requests race", async () => {
    const v = await signUpConfirmed("racer@example.com");
    const userId = (await v.session())!.user.id;
    await db()
      .delete(organization)
      .where(eq(organization.slug, personalSlug(userId)));

    const [a, b] = await Promise.all([
      ensurePersonalHousehold(db(), userId),
      ensurePersonalHousehold(db(), userId),
    ]);
    expect(a).toBe(b);
    const rows = await db()
      .select()
      .from(organization)
      .where(eq(organization.slug, personalSlug(userId)))
      .all();
    expect(rows).toHaveLength(1);
  });

  it("is created for accounts made before households existed", async () => {
    const v = await signUpConfirmed("early.bird@example.com", "Rose");
    const before = await household(v);
    // Simulate an account from before B3: no household, and a session that points nowhere.
    await db().delete(organization).where(eq(organization.id, before.id));
    const after = await household(v);
    expect(after.id).not.toBe(before.id);
    expect(after).toMatchObject({ name: "Rose's kitchen", role: "owner" });
  });
});

describe("household access", () => {
  it("never reaches another person's household, even if the session points there", async () => {
    const june = await signUpConfirmed("june.access@example.com", "June");
    const rose = await signUpConfirmed("rose.access@example.com", "Rose");
    const junes = await household(june);
    const roses = await household(rose);

    // Point June's session at Rose's household directly in the database.
    const juneSession = (await june.session())!.session.id;
    await db()
      .update(session)
      .set({ activeOrganizationId: roses.id })
      .where(eq(session.id, juneSession));

    const seen = await household(june);
    expect(seen.id).toBe(junes.id);
    expect(seen.members.map((m) => m.name)).toEqual(["June"]);
    // ...and the session is put back to June's own household.
    expect((await june.session())?.session.activeOrganizationId).toBe(junes.id);
  });

  it("refuses signed-out requests", async () => {
    const res = await visitor().request("/api/household");
    expect(res.status).toBe(401);
  });

  it("keeps Better Auth's household endpoints closed", async () => {
    const v = await signUpConfirmed("closed.doors@example.com");
    const own = await household(v);
    for (const [path, body] of [
      ["/api/auth/organization/create", { name: "Mine", slug: "mine" }],
      ["/api/auth/organization/delete", { organizationId: own.id }],
      ["/api/auth/organization/update", { organizationId: own.id, data: { name: "Hacked" } }],
      ["/api/auth/organization/set-active", { organizationId: null }],
      ["/api/auth/organization/invite-member", { email: "x@example.com", role: "member" }],
    ] as const) {
      const res = await v.request(path, { body });
      expect(res.status, path).toBe(404);
    }
    expect((await household(v)).name).toBe(own.name);
  });
});

describe("account color scheme", () => {
  it("is saved to the account and comes back with the session", async () => {
    const v = await signUpConfirmed("colors@example.com");
    expect((await v.session())?.user.colorScheme ?? null).toBeNull();

    const res = await v.request("/api/account/appearance", {
      method: "PUT",
      body: { colorScheme: "heirloom" },
    });
    expect(res.status).toBe(200);
    expect((await v.session())?.user.colorScheme).toBe("heirloom");
  });

  it("only accepts real color schemes", async () => {
    const v = await signUpConfirmed("bad.colors@example.com");
    const res = await v.request("/api/account/appearance", {
      method: "PUT",
      body: { colorScheme: "neon" },
    });
    expect(res.status).toBe(400);
    expect((await v.session())?.user.colorScheme ?? null).toBeNull();
  });

  it("can't be set through Better Auth's own update-user endpoint", async () => {
    const v = await signUpConfirmed("sneaky.colors@example.com");
    await v.request("/api/auth/update-user", { body: { colorScheme: "<script>" } });
    expect((await v.session())?.user.colorScheme ?? null).toBeNull();
  });

  it("needs a signed-in account", async () => {
    const res = await visitor().request("/api/account/appearance", {
      method: "PUT",
      body: { colorScheme: "harbor" },
    });
    expect(res.status).toBe(401);
  });
});

describe("account units (phase F1)", () => {
  it("is saved to the account and comes back with the session", async () => {
    const v = await signUpConfirmed("units@example.com");
    expect((await v.session())?.user.units ?? null).toBeNull();
    const res = await v.request("/api/account/units", { method: "PUT", body: { units: "metric" } });
    expect(res.status).toBe(200);
    expect((await v.session())?.user.units).toBe("metric");
  });

  it("only accepts as written, US or metric, and not through update-user", async () => {
    const v = await signUpConfirmed("bad.units@example.com");
    const res = await v.request("/api/account/units", {
      method: "PUT",
      body: { units: "imperial" },
    });
    expect(res.status).toBe(400);
    await v.request("/api/auth/update-user", { body: { units: "metric" } });
    expect((await v.session())?.user.units ?? null).toBeNull();
  });

  it("needs a signed-in account", async () => {
    const res = await visitor().request("/api/account/units", {
      method: "PUT",
      body: { units: "us" },
    });
    expect(res.status).toBe(401);
  });
});

describe("how steps show their ingredients (U70)", () => {
  const put = (choice: unknown) => ({ method: "PUT", body: { choice } });

  it("is saved to the account, and only as off, under or in the text", async () => {
    const v = await signUpConfirmed("steps@example.com");
    expect((await v.session())?.user.stepIngredients ?? null).toBeNull();
    expect((await v.request("/api/account/step-ingredients", put("inline"))).status).toBe(400);
    await v.request("/api/auth/update-user", { body: { stepIngredients: "under" } });
    expect((await v.session())?.user.stepIngredients ?? null).toBeNull();
    expect((await v.request("/api/account/step-ingredients", put("text"))).status).toBe(200);
    expect((await v.session())?.user.stepIngredients).toBe("text");
    expect((await visitor().request("/api/account/step-ingredients", put("off"))).status).toBe(401);
  });
});

describe("print choices (phase F6)", () => {
  const options = { ...DEFAULT_PRINT, layout: "card4x6", qr: false };

  it("are saved to the account and come back with the session", async () => {
    const v = await signUpConfirmed("print@example.com");
    expect((await v.session())?.user.printOptions ?? null).toBeNull();
    const res = await v.request("/api/account/print", { method: "PUT", body: { options } });
    expect(res.status).toBe(200);
    expect(JSON.parse((await v.session())?.user.printOptions ?? "null")).toEqual(options);
  });

  it("only take a whole, correct set of choices, and not through update-user", async () => {
    const v = await signUpConfirmed("bad.print@example.com");
    for (const bad of [
      { ...options, layout: "poster" },
      { ...options, qr: "yes" },
      { ...options, extra: true },
      { layout: "standard" },
      "standard",
    ]) {
      const res = await v.request("/api/account/print", { method: "PUT", body: { options: bad } });
      expect(res.status).toBe(400);
    }
    await v.request("/api/auth/update-user", { body: { printOptions: JSON.stringify(options) } });
    expect((await v.session())?.user.printOptions ?? null).toBeNull();
  });

  it("need a signed-in account", async () => {
    const res = await visitor().request("/api/account/print", {
      method: "PUT",
      body: { options },
    });
    expect(res.status).toBe(401);
  });
});

describe("quick searches (U18)", () => {
  const items = [
    quick.time(45),
    quick.without("mushroom"),
    quick.search("a1b2-c3"),
    quick.favorites,
  ];

  it("are saved to the account in their order and come back with the session", async () => {
    const v = await signUpConfirmed("quick@example.com");
    // Never set: the app shows the starting list.
    expect((await v.session())?.user.quickSearches ?? null).toBeNull();
    const res = await v.request("/api/account/quick-searches", { method: "PUT", body: { items } });
    expect(res.status).toBe(200);
    expect(JSON.parse((await v.session())?.user.quickSearches ?? "null")).toEqual(items);
    // Emptied is kept as empty, not the starting list.
    await v.request("/api/account/quick-searches", { method: "PUT", body: { items: [] } });
    expect((await v.session())?.user.quickSearches).toBe("[]");
  });

  it("have room for every saved search beside the tick lines", async () => {
    const v = await signUpConfirmed("full.quick@example.com");
    const full = [
      ...Array.from({ length: 60 }, (_, i) => quick.with(`w${i}`)),
      ...Array.from({ length: 100 }, (_, i) => quick.search(`s${i}`)),
    ];
    const res = await v.request("/api/account/quick-searches", {
      method: "PUT",
      body: { items: full },
    });
    expect(res.status).toBe(200);
  });

  it("only take a whole, correct list, and not through update-user", async () => {
    const v = await signUpConfirmed("bad.quick@example.com");
    for (const bad of [
      [quick.time(31)],
      [quick.favorites, quick.favorites],
      [quick.with("Lime"), quick.with("lime")],
      [{ ...quick.photo, extra: true }],
      [{ type: "filter", filter: "category", value: "desserts" }],
      Array.from({ length: 61 }, (_, i) => quick.with(`w${i}`)),
      Array.from({ length: 101 }, (_, i) => quick.search(`s${i}`)),
      "favorites",
      null,
    ]) {
      const res = await v.request("/api/account/quick-searches", {
        method: "PUT",
        body: { items: bad },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_quick_searches" });
    }
    await v.request("/api/auth/update-user", { body: { quickSearches: JSON.stringify(items) } });
    expect((await v.session())?.user.quickSearches ?? null).toBeNull();
  });

  it("need a signed-in account", async () => {
    const res = await visitor().request("/api/account/quick-searches", {
      method: "PUT",
      body: { items },
    });
    expect(res.status).toBe(401);
  });
});

describe("the recipe list's starting view (U43)", () => {
  it("is saved to the account and comes back with the session", async () => {
    const v = await signUpConfirmed("list.views@example.com");
    // Never set: cards on larger screens, the list on phones.
    expect((await v.session())?.user.listViews ?? null).toBeNull();
    const views = { wide: "list", narrow: "cards" };
    const res = await v.request("/api/account/list-views", { method: "PUT", body: { views } });
    expect(res.status).toBe(200);
    expect(JSON.parse((await v.session())?.user.listViews ?? "null")).toEqual(views);
  });

  it("only takes both choices, and not through update-user", async () => {
    const v = await signUpConfirmed("bad.list.views@example.com");
    for (const bad of [
      { wide: "list" },
      { wide: "list", narrow: "grid" },
      { wide: "list", narrow: "cards", extra: "list" },
      ["list", "cards"],
      "list",
      null,
    ]) {
      const res = await v.request("/api/account/list-views", {
        method: "PUT",
        body: { views: bad },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_list_views" });
    }
    await v.request("/api/auth/update-user", {
      body: { listViews: JSON.stringify({ wide: "list", narrow: "list" }) },
    });
    expect((await v.session())?.user.listViews ?? null).toBeNull();
  });

  it("needs a signed-in account", async () => {
    const res = await visitor().request("/api/account/list-views", {
      method: "PUT",
      body: { views: { wide: "list", narrow: "list" } },
    });
    expect(res.status).toBe(401);
  });
});

describe("the recipe list's columns (U43 part 2)", () => {
  it("are saved to the account and come back with the session", async () => {
    const v = await signUpConfirmed("list.columns@example.com");
    // Never set: Fennl's own columns.
    expect((await v.session())?.user.listColumns ?? null).toBeNull();
    const columns = { columns: ["serves", "time", "made"], categories: false };
    const res = await v.request("/api/account/list-columns", { method: "PUT", body: { columns } });
    expect(res.status).toBe(200);
    expect(JSON.parse((await v.session())?.user.listColumns ?? "null")).toEqual(columns);
  });

  it("only take a whole, correct choice, and not through update-user", async () => {
    const v = await signUpConfirmed("bad.list.columns@example.com");
    for (const bad of [
      { columns: ["time", "time"], categories: true },
      { columns: ["calories"], categories: true },
      { columns: ["time"] },
      { columns: ["time"], categories: "yes" },
      ["time"],
      null,
    ]) {
      const res = await v.request("/api/account/list-columns", {
        method: "PUT",
        body: { columns: bad },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_list_columns" });
    }
    await v.request("/api/auth/update-user", {
      body: { listColumns: JSON.stringify({ columns: ["time"], categories: true }) },
    });
    expect((await v.session())?.user.listColumns ?? null).toBeNull();
  });

  it("need a signed-in account", async () => {
    const res = await visitor().request("/api/account/list-columns", {
      method: "PUT",
      body: { columns: { columns: ["time"], categories: true } },
    });
    expect(res.status).toBe(401);
  });
});

describe("hiding nutrition (phase F4)", () => {
  it("is saved to the account and comes back with the session", async () => {
    const v = await signUpConfirmed("nutrition@example.com");
    expect((await v.session())?.user.hideNutrition ?? false).toBe(false);
    const res = await v.request("/api/account/nutrition", {
      method: "PUT",
      body: { hidden: true },
    });
    expect(res.status).toBe(200);
    expect((await v.session())?.user.hideNutrition).toBe(true);
  });

  it("only takes yes or no, and not through update-user", async () => {
    const v = await signUpConfirmed("bad.nutrition@example.com");
    const res = await v.request("/api/account/nutrition", {
      method: "PUT",
      body: { hidden: "yes" },
    });
    expect(res.status).toBe(400);
    await v.request("/api/auth/update-user", { body: { hideNutrition: true } });
    expect((await v.session())?.user.hideNutrition ?? false).toBe(false);
  });

  it("needs a signed-in account", async () => {
    const res = await visitor().request("/api/account/nutrition", {
      method: "PUT",
      body: { hidden: true },
    });
    expect(res.status).toBe(401);
  });
});
