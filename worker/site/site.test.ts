import { env } from "cloudflare:test";
import { desc, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AdminInviteRequest,
  AdminInviteRequests,
  InviteCodeChoice,
} from "../../shared/inviteRequests";
import { forgetCachedAccessKeys } from "../admin/access";
import { database } from "../db/client";
import { adminAuditLog, appSetting, inviteRequest, promoCode, session, user } from "../db/schema";
import { devOutbox } from "../email/outbox";
import { app } from "../index";
import { setUpDatabase, signUpConfirmed, type Visitor } from "../test/visitor";
import { removeUnconfirmedInviteRequests } from "./inviteRequests";
import { sitePage } from "./site";
import { TEST_TOKEN } from "./turnstile";

// The front page (U57): its address, kept to Cloudflare Access until it's public, its links to
// the app, and Ask for an invite.

const db = () => database(env.DB);
const SITE = "fennl.example.test";
const APP = "beta.example.test";
const TEAM = "fennl-test.cloudflareaccess.com";
const SITE_AUD = "aud-site-1";
const ADMIN_AUD = "aud-admin-1";

const PAGE = `<!doctype html><html><body>
<a id="home" href="/" data-site="/">Fennl</a>
<a id="join" href="/join" data-site="/join">Join</a>
<a id="signin" href="/sign-in" data-app="/sign-in">Sign in</a>
<form id="code" method="get" action="/sign-up" data-app="/sign-up"></form>
<main data-confirm-host><section id="confirm"><form method="post" action="/api/invite-requests/confirm" data-site="/api/invite-requests/confirm"><input type="hidden" name="token" value="" data-confirm-token></form></section>
<section id="ask" data-ask><form method="post" action="/api/invite-requests" data-site="/api/invite-requests"></form></section></main>
</body></html>`;

/** A stand-in for the built files: the two pages as HTML, anything else by its path. */
const ASSETS = {
  fetch: async (input: RequestInfo | URL) => {
    const path = new URL(input instanceof Request ? input.url : input).pathname;
    if (path === "/site/" || path === "/site/join") {
      return new Response(PAGE.replace("<body>", `<body data-page="${path}">`), {
        headers: { "content-type": "text/html" },
      });
    }
    return new Response(`asset ${path}`);
  },
} as unknown as Fetcher;

/** Production with the front page set up, hidden unless `public`. */
function production(extra: Partial<Env> = {}): Env {
  const { ACCESS_DEV_BYPASS: _bypass, ...rest } = env;
  void _bypass;
  return {
    ...rest,
    ASSETS,
    APP_HOSTNAME: APP,
    ADMIN_HOSTNAME: "admin.example.test",
    SITE_HOSTNAME: SITE,
    SITE_PUBLIC: "false",
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: ADMIN_AUD,
    SITE_ACCESS_AUD: SITE_AUD,
    ...extra,
  };
}

const get = (url: string, environment: Env, headers: Record<string, string> = {}) =>
  app.request(url, { headers, redirect: "manual" }, environment);

// ---- Access tokens, signed as Cloudflare would (as in worker/admin/access.test.ts) ----

function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

let keyPair: CryptoKeyPair;

async function token(aud: string) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", kid: "key-1", typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({ aud: [aud], iss: `https://${TEAM}`, exp: now + 600, iat: now }),
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    keyPair.privateKey,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${b64url(new Uint8Array(signature))}`;
}

beforeAll(async () => {
  await setUpDatabase();
});

beforeEach(async () => {
  forgetCachedAccessKeys();
  keyPair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === `https://${TEAM}/cdn-cgi/access/certs`) {
      return Response.json({ keys: [{ ...jwk, kid: "key-1", alg: "RS256" }] });
    }
    return realFetch(input, init);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("which page a path is", () => {
  it("reads the front page's own paths on its address, and /site paths elsewhere", () => {
    expect(sitePage("/", true)).toBe("/site/");
    expect(sitePage("/join", true)).toBe("/site/join");
    expect(sitePage("/join/", true)).toBe("/site/join");
    expect(sitePage("/site", false)).toBe("/site/");
    expect(sitePage("/site/", false)).toBe("/site/");
    expect(sitePage("/site/join", false)).toBe("/site/join");
    expect(sitePage("/pricing", true)).toBeNull();
    expect(sitePage("/site/join", true)).toBeNull();
  });
});

describe("the front page while hidden", () => {
  it("is Not found, never listed, for anyone Access didn't let in", async () => {
    for (const path of ["/", "/join", "/assets/site.css", "/api/invite-requests"]) {
      const res = await get(`https://${SITE}${path}`, production());
      expect(res.status, path).toBe(404);
      expect(res.headers.get("x-robots-tag"), path).toBe("noindex, nofollow");
    }
    // The admin area's token never opens it.
    const admin = await get(`https://${SITE}/`, production(), {
      "cf-access-jwt-assertion": await token(ADMIN_AUD),
    });
    expect(admin.status).toBe(404);
    // Without its own Access tag it's closed to everyone.
    const untagged = await get(`https://${SITE}/`, production({ SITE_ACCESS_AUD: "" }), {
      "cf-access-jwt-assertion": await token(SITE_AUD),
    });
    expect(untagged.status).toBe(404);
  });

  it("shows its pages to people Access let in, still telling search engines to stay away", async () => {
    const headers = { "cf-access-jwt-assertion": await token(SITE_AUD) };
    const home = await get(`https://${SITE}/`, production(), headers);
    expect(home.status).toBe(200);
    expect(home.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(home.headers.get("cache-control")).toBe("private, no-store");
    const html = await home.text();
    expect(html).toContain('data-page="/site/"');
    // Links to the app go to its address; the front page's own links stay on this one.
    expect(html).toContain(`href="https://${APP}/sign-in"`);
    expect(html).toContain(`action="https://${APP}/sign-up"`);
    expect(html).toContain('id="home" href="/"');
    expect(html).toContain('id="join" href="/join"');
    expect(html).toContain('action="/api/invite-requests"');

    const join = await get(`https://${SITE}/join?asked=check`, production(), headers);
    const joinHtml = await join.text();
    expect(joinHtml).toContain('data-page="/site/join"');
    expect(joinHtml).toContain('data-state="check"');

    const css = await get(`https://${SITE}/assets/site.css`, production(), headers);
    expect(await css.text()).toBe("asset /assets/site.css");
    expect(css.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    // Nothing of the app answers on the front page's address.
    expect((await get(`https://${SITE}/recipes`, production(), headers)).status).toBe(404);
    expect((await get(`https://${SITE}/api/auth/get-session`, production(), headers)).status).toBe(
      404,
    );
  });

  it("asks search engines not to look, and sends www. to the bare address", async () => {
    const robots = await get(`https://${SITE}/robots.txt`, production());
    expect(robots.status).toBe(200);
    expect(await robots.text()).toContain("Disallow: /");

    const www = await get(`https://www.${SITE}/join?x=1`, production());
    expect(www.status).toBe(301);
    expect(www.headers.get("location")).toBe(`https://${SITE}/join?x=1`);
  });

  it("isn't on the app's address in production", async () => {
    expect((await get(`https://${APP}/site`, production())).status).toBe(404);
    expect((await get(`https://${APP}/site/join`, production())).status).toBe(404);
  });
});

describe("the front page once public", () => {
  it("answers everyone and lets search engines list it", async () => {
    const live = production({ SITE_PUBLIC: "true" });
    const home = await get(`https://${SITE}/`, live);
    expect(home.status).toBe(200);
    expect(home.headers.get("x-robots-tag")).toBeNull();
    expect(home.headers.get("cache-control")).toBe("public, max-age=300");
    expect(await (await get(`https://${SITE}/robots.txt`, live)).text()).toContain("Allow: /");
  });
});

describe("the front page in previews and locally", () => {
  it("is under /site, with its links kept under /site and the app's on this address", async () => {
    const res = await get("http://localhost/site/join", { ...env, ASSETS });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('href="http://localhost/sign-in"');
    expect(html).toContain('id="home" href="/site"');
    expect(html).toContain('id="join" href="/site/join"');
    expect(html).toContain('action="/site/api/invite-requests"');
  });

  it("is closed to anyone the preview's Access didn't let in", async () => {
    const { ACCESS_DEV_BYPASS: _bypass, ...rest } = env;
    void _bypass;
    expect((await get("https://preview.example.test/site", { ...rest, ASSETS })).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------------------------

let ipCounter = 0;
const nextIp = () => `198.51.100.${++ipCounter}`;

async function ask(body: unknown, ip = nextIp(), form = false, extra: Partial<Env> = {}) {
  const live = production({ SITE_PUBLIC: "true", ...extra });
  return app.request(
    `https://${SITE}/api/invite-requests`,
    {
      method: "POST",
      redirect: "manual",
      headers: form
        ? { "cf-connecting-ip": ip }
        : { "cf-connecting-ip": ip, "content-type": "application/json" },
      body: form ? (body as FormData) : JSON.stringify(body),
    },
    live,
  );
}

const kept = (email: string) =>
  db().select().from(inviteRequest).where(eq(inviteRequest.email, email)).all();

/** The secret in the newest confirm email to an address. */
function confirmToken(email: string): string {
  const [latest] = devOutbox.list(email);
  expect(latest?.subject).toBe("Confirm your email for the Fennl beta");
  const link = new URL(latest!.text.match(/https:\/\/\S+/)![0]);
  expect(`${link.origin}${link.pathname}`).toBe(`https://${SITE}/join`);
  return link.searchParams.get("confirm")!;
}

async function pressConfirm(token: string) {
  const form = new FormData();
  form.set("token", token);
  return app.request(
    `https://${SITE}/api/invite-requests/confirm`,
    { method: "POST", redirect: "manual", headers: { "cf-connecting-ip": nextIp() }, body: form },
    production({ SITE_PUBLIC: "true" }),
  );
}

async function askAndConfirm(email: string) {
  expect(await (await ask({ email })).json()).toEqual({ result: "check" });
  expect((await pressConfirm(confirmToken(email))).headers.get("location")).toBe(
    "/join?confirmed=yes#confirm",
  );
}

describe("Ask for an invite", () => {
  it("emails a confirm link once, keeping the address unconfirmed, with the same answer", async () => {
    const first = await ask({ email: "  June@Example.com " });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ result: "check" });
    const [row] = await kept("june@example.com");
    expect(row?.confirmedAt).toBeNull();
    expect(row?.confirmTokenHash).toMatch(/^[0-9a-f]{64}$/);
    const token = confirmToken("june@example.com");
    expect(row?.confirmTokenHash).not.toContain(token);

    // Asked again soon: no second email, the same answer.
    const again = await ask({ email: "june@example.com" });
    expect(await again.json()).toEqual({ result: "check" });
    expect(devOutbox.list("june@example.com")).toHaveLength(1);
    expect(await kept("june@example.com")).toHaveLength(1);
  });

  it("shows the link's button, confirms once, and says when a link has stopped working", async () => {
    await ask({ email: "willa@example.com" });
    const token = confirmToken("willa@example.com");
    const live = production({ SITE_PUBLIC: "true" });

    const page = await (await get(`https://${SITE}/join?confirm=${token}`, live)).text();
    expect(page).toContain('data-confirm-host data-confirm="ready"');
    expect(page).toContain(`value="${token}"`);
    expect(page).toContain('action="/api/invite-requests/confirm"');
    // Only a secret of the right shape is put on the page.
    const odd = await (await get(`https://${SITE}/join?confirm=%22%3E%3Cscript%3E`, live)).text();
    expect(odd).toContain('data-confirm="expired"');
    expect(odd).not.toContain("<script>");

    expect(await kept("willa@example.com").then(([r]) => r?.confirmedAt)).toBeNull();
    const pressed = await pressConfirm(token);
    expect(pressed.status).toBe(303);
    expect(pressed.headers.get("location")).toBe("/join?confirmed=yes#confirm");
    const [row] = await kept("willa@example.com");
    expect(row?.confirmedAt).not.toBeNull();
    expect(row?.confirmTokenHash).toBeNull();
    expect((await pressConfirm(token)).headers.get("location")).toBe(
      "/join?confirmed=expired#confirm",
    );
    const after = await (await get(`https://${SITE}/join?confirmed=yes`, live)).text();
    expect(after).toContain('data-confirm="yes"');

    // A confirmed address asking again gets no email.
    expect(await (await ask({ email: "willa@example.com" })).json()).toEqual({ result: "check" });
    expect(devOutbox.list("willa@example.com")).toHaveLength(1);
  });

  it("turns away what isn't an address, and too many tries", async () => {
    const bad = await ask({ email: "not an email" });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ result: "invalid" });

    const ip = nextIp();
    for (let i = 0; i < 5; i++) {
      expect((await ask({ email: `try${i}@example.com` }, ip)).status).toBe(200);
    }
    const busy = await ask({ email: "try5@example.com" }, ip);
    expect(busy.status).toBe(429);
    expect(await busy.json()).toEqual({ result: "busy" });
    expect(await kept("try5@example.com")).toHaveLength(0);
  });

  it("works as a plain form, going back to Join the beta with the answer", async () => {
    const form = new FormData();
    form.set("email", "rose@example.com");
    const res = await ask(form, nextIp(), true);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/join?asked=check#ask");
    expect(await kept("rose@example.com")).toHaveLength(1);
  });

  it("checks Cloudflare's token when there's a secret key, and puts the site key on the page", async () => {
    const passing = {
      TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
      TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
    };
    const none = await ask({ email: "bot@example.com" }, nextIp(), false, passing);
    expect(none.status).toBe(403);
    expect(await none.json()).toEqual({ result: "robot" });
    const wrong = await ask(
      { email: "bot@example.com", turnstile: "made-up" },
      nextIp(),
      false,
      passing,
    );
    expect(await wrong.json()).toEqual({ result: "robot" });
    expect(await kept("bot@example.com")).toHaveLength(0);

    const person = await ask(
      { email: "person@example.com", turnstile: TEST_TOKEN },
      nextIp(),
      false,
      passing,
    );
    expect(await person.json()).toEqual({ result: "check" });
    expect(await kept("person@example.com")).toHaveLength(1);

    const failing = await ask(
      { email: "person2@example.com", turnstile: TEST_TOKEN },
      nextIp(),
      false,
      { TURNSTILE_SECRET_KEY: "2x0000000000000000000000000000000AA" },
    );
    expect(await failing.json()).toEqual({ result: "robot" });

    const page = await (
      await get(`https://${SITE}/join`, production({ SITE_PUBLIC: "true", ...passing }))
    ).text();
    expect(page).toContain('data-turnstile="1x00000000000000000000AA"');
    const without = await (
      await get(`https://${SITE}/join`, production({ SITE_PUBLIC: "true" }))
    ).text();
    expect(without).not.toContain("data-turnstile");
    expect(without).not.toContain("data-paused");
  });

  it("says it's closed while an admin has stopped taking requests", async () => {
    await db().insert(appSetting).values({
      key: "invite_requests_open",
      value: "false",
      updatedAt: new Date(),
      updatedBy: null,
    });
    try {
      expect(await (await ask({ email: "late@example.com" })).json()).toEqual({
        result: "closed",
      });
      expect(await kept("late@example.com")).toHaveLength(0);
      // Join the beta says so from the start: the box is marked, the home page isn't touched.
      const live = production({ SITE_PUBLIC: "true" });
      expect(await (await get(`https://${SITE}/join`, live)).text()).toContain("data-paused");
      expect(await (await get(`https://${SITE}/`, live)).text()).not.toContain("data-paused");
    } finally {
      await db().delete(appSetting).where(eq(appSetting.key, "invite_requests_open"));
    }
  });

  it("is removed by the hourly job when its link was never used", async () => {
    await ask({ email: "never@example.com" });
    await askAndConfirm("kept@example.com");
    const week = 8 * 24 * 60 * 60 * 1000;
    expect(
      await removeUnconfirmedInviteRequests(db(), new Date(Date.now() + week)),
    ).toBeGreaterThan(0);
    expect(await kept("never@example.com")).toHaveLength(0);
    expect(await kept("kept@example.com")).toHaveLength(1);
  });

  it("isn't open while the front page is hidden", async () => {
    const res = await app.request(
      `https://${SITE}/api/invite-requests`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "hidden@example.com" }),
      },
      production(),
    );
    expect(res.status).toBe(404);
    expect(await kept("hidden@example.com")).toHaveLength(0);
  });
});

describe("Join the beta for admins", () => {
  let admin: Visitor;
  let adminId: string;

  beforeAll(async () => {
    admin = await signUpConfirmed("invite-admin@example.com", "Brian Admin");
    adminId = (await admin.session())!.user.id;
    await db().update(user).set({ role: "admin" }).where(eq(user.id, adminId));
  });

  beforeEach(async () => {
    await db()
      .update(session)
      .set({ authMethod: "passkey", createdAt: new Date(), lastActiveAt: new Date() })
      .where(eq(session.userId, adminId));
  });

  const lastAction = async () =>
    (await db().select().from(adminAuditLog).orderBy(desc(adminAuditLog.createdAt)).limit(1).get())
      ?.action;

  const list = async () =>
    (await (await admin.request("/api/admin/invite-requests")).json()) as AdminInviteRequests;

  const find = async (email: string) => (await list()).requests.find((r) => r.email === email)!;

  async function newCode(code: string, maxUses: number | null) {
    const id = crypto.randomUUID();
    await db()
      .insert(promoCode)
      .values({
        id,
        code,
        label: `Wave ${code}`,
        tier: "individual",
        accessDays: 90,
        allowsSignUp: true,
        maxUses,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    return id;
  }

  it("lists where each stands, marks one invited and back, and removes one, each audited", async () => {
    await askAndConfirm("older@example.com");
    await askAndConfirm("newer@example.com");
    await ask({ email: "unsure@example.com" });
    // Someone who asked and then made an account.
    await askAndConfirm("invite-admin@example.com");

    const { open, requests } = await list();
    expect(open).toBe(true);
    const emails = requests.map((r) => r.email);
    expect(emails.indexOf("newer@example.com")).toBeLessThan(emails.indexOf("older@example.com"));
    expect((await find("unsure@example.com")).status).toBe("unconfirmed");
    expect((await find("invite-admin@example.com")).status).toBe("joined");
    const older = await find("older@example.com");
    expect(older.status).toBe("waiting");

    const marked = await admin.request(`/api/admin/invite-requests/${older.id}/invited`, {
      body: {},
    });
    expect(((await marked.json()) as AdminInviteRequest).status).toBe("invited");
    expect(await lastAction()).toBe("invite_request.invited");

    const unmarked = await admin.request(`/api/admin/invite-requests/${older.id}/invited`, {
      body: { invited: false },
    });
    expect(((await unmarked.json()) as AdminInviteRequest).status).toBe("waiting");
    expect(await lastAction()).toBe("invite_request.not_invited");

    expect(
      (await admin.request(`/api/admin/invite-requests/${older.id}`, { method: "DELETE" })).status,
    ).toBe(200);
    expect(await lastAction()).toBe("invite_request.removed");
    expect(await kept("older@example.com")).toHaveLength(0);
    // The log names the request, never the address.
    const logged = await db().select().from(adminAuditLog).all();
    expect(logged.some((row) => row.details?.includes("older@example.com"))).toBe(false);
  });

  it("sends invites with a code to confirmed addresses only, with a link to sign up", async () => {
    await askAndConfirm("guest1@example.com");
    await askAndConfirm("guest2@example.com");
    await ask({ email: "guest3@example.com" });
    const small = await newCode("SMALL-1", 1);
    const roomy = await newCode("ROOMY-1", null);

    const codes = (await (
      await admin.request("/api/admin/invite-requests/codes")
    ).json()) as InviteCodeChoice[];
    expect(codes.find((c) => c.id === small)?.left).toBe(1);
    expect(codes.find((c) => c.id === roomy)?.left).toBeNull();

    const ids = [
      (await find("guest1@example.com")).id,
      (await find("guest2@example.com")).id,
      (await find("guest3@example.com")).id,
    ];
    const tooFew = await admin.request("/api/admin/invite-requests/send", {
      body: { ids, codeId: small },
    });
    expect(tooFew.status).toBe(400);
    expect(await tooFew.json()).toEqual({ error: "not_enough_uses", left: 1 });
    expect(
      (
        await admin.request("/api/admin/invite-requests/send", {
          body: { ids: [ids[2]], codeId: roomy },
        })
      ).status,
    ).toBe(400);

    const sent = await admin.request("/api/admin/invite-requests/send", {
      body: { ids, codeId: roomy },
    });
    expect(await sent.json()).toEqual({ sent: 2, failed: [] });
    expect(await lastAction()).toBe("invite_request.invites_sent");
    const email = devOutbox.list("guest1@example.com")[0]!;
    expect(email.subject).toBe("Your invite to the Fennl beta");
    expect(email.text).toContain("ROOMY-1");
    expect(email.text).toContain("/sign-up?code=ROOMY-1");
    expect(devOutbox.list("guest3@example.com")).toHaveLength(1); // only its confirm email
    const guest1 = await find("guest1@example.com");
    expect(guest1.status).toBe("invited");
    expect(guest1.inviteCode).toBe("ROOMY-1");
    expect((await find("guest3@example.com")).status).toBe("unconfirmed");
  });

  it("stops and starts taking requests, audited", async () => {
    const off = await admin.request("/api/admin/invite-requests/open", {
      method: "PUT",
      body: { open: false },
    });
    expect(await off.json()).toEqual({ open: false });
    expect(await lastAction()).toBe("setting.changed");
    expect((await list()).open).toBe(false);
    expect(await (await ask({ email: "shut@example.com" })).json()).toEqual({ result: "closed" });
    await admin.request("/api/admin/invite-requests/open", { method: "PUT", body: { open: true } });
    expect((await list()).open).toBe(true);
  });

  it("are for admins only", async () => {
    const person = await signUpConfirmed("not-admin@example.com");
    expect((await person.request("/api/admin/invite-requests")).status).toBe(403);
    expect(
      (
        await person.request("/api/admin/invite-requests/send", {
          body: { ids: ["x"], codeId: "y" },
        })
      ).status,
    ).toBe(403);
  });
});
