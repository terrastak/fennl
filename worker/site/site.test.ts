import { env } from "cloudflare:test";
import { desc, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminInviteRequest } from "../../shared/inviteRequests";
import { forgetCachedAccessKeys } from "../admin/access";
import { database } from "../db/client";
import { adminAuditLog, inviteRequest, session, user } from "../db/schema";
import { app } from "../index";
import { setUpDatabase, signUpConfirmed, type Visitor } from "../test/visitor";
import { sitePage } from "./site";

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
<section id="ask" data-ask><form method="post" action="/api/invite-requests" data-site="/api/invite-requests"></form></section>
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

    const join = await get(`https://${SITE}/join?asked=yes`, production(), headers);
    const joinHtml = await join.text();
    expect(joinHtml).toContain('data-page="/site/join"');
    expect(joinHtml).toContain('data-state="yes"');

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

async function ask(body: unknown, ip = nextIp(), form = false) {
  const live = production({ SITE_PUBLIC: "true" });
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

describe("Ask for an invite", () => {
  it("keeps an address once, lowercased, with the same answer every time", async () => {
    const first = await ask({ email: "  June@Example.com " });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ result: "yes" });
    const again = await ask({ email: "june@example.com" });
    expect(await again.json()).toEqual({ result: "yes" });
    expect(await kept("june@example.com")).toHaveLength(1);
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
    expect(res.headers.get("location")).toBe("/join?asked=yes#ask");
    expect(await kept("rose@example.com")).toHaveLength(1);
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

describe("invite requests for admins", () => {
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

  it("lists them newest first, marks one invited and back, and removes one, each audited", async () => {
    await ask({ email: "older@example.com" });
    await ask({ email: "newer@example.com" });
    const list = (await (
      await admin.request("/api/admin/invite-requests")
    ).json()) as AdminInviteRequest[];
    const emails = list.map((r) => r.email);
    expect(emails.indexOf("newer@example.com")).toBeLessThan(emails.indexOf("older@example.com"));
    const older = list.find((r) => r.email === "older@example.com")!;
    expect(older.invitedAt).toBeNull();

    const marked = await admin.request(`/api/admin/invite-requests/${older.id}/invited`, {
      body: {},
    });
    expect(((await marked.json()) as AdminInviteRequest).invitedAt).not.toBeNull();
    expect(await lastAction()).toBe("invite_request.invited");

    const unmarked = await admin.request(`/api/admin/invite-requests/${older.id}/invited`, {
      body: { invited: false },
    });
    expect(((await unmarked.json()) as AdminInviteRequest).invitedAt).toBeNull();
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

  it("are for admins only", async () => {
    const person = await signUpConfirmed("not-admin@example.com");
    expect((await person.request("/api/admin/invite-requests")).status).toBe(403);
  });
});
