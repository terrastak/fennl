import { and, count, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { normalizeEmail } from "../../shared/email";
import {
  CONFIRM_DAYS,
  MAX_INVITES_AT_ONCE,
  type AdminInviteRequest,
  type AdminInviteRequests,
  type AskResult,
  type ConfirmResult,
  type InviteCodeChoice,
  type InviteRequestStatus,
  type SendInvitesResult,
} from "../../shared/inviteRequests";
import { appOrigin } from "../admin/accountRoutes";
import { recordAdminAction } from "../admin/audit";
import { requireAdmin, type AdminContext } from "../admin/requireAdmin";
import { codeProblem } from "../codes/codes";
import { database, type Database } from "../db/client";
import { inviteRequest, promoCode, user } from "../db/schema";
import { createEmailSender } from "../email/email";
import { betaInviteEmail, inviteRequestConfirmEmail } from "../email/templates";
import { withinRateLimit } from "../rateLimit";
import { readSetting, writeSetting } from "../settings/settings";
import { checkTurnstile } from "./turnstile";

/**
 * Ask for an invite (U57, owner's choices 2026-12-10): the front page's Join the beta keeps the
 * address of someone without a code, once Cloudflare's check (./turnstile.ts) says a person
 * asked and they've used the link in "Confirm your address". The page answers the same whether
 * or not the address was already there or an email went, so it can't tell anyone who asked.
 * The admin console's Join the beta sends confirmed addresses an invite with a code.
 */

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** Five tries an hour from one connection: plenty for a typo, too few to fill the list. */
const ASK_TRIES = { max: 5, windowMs: 60 * MINUTE };

/** Confirm links pressed from one connection: generous, but no guessing. */
const CONFIRM_TRIES = { max: 20, windowMs: 60 * MINUTE };

/** One confirm email an address every 10 minutes at most, however often it's typed. */
const CONFIRM_EMAIL_GAP = 10 * MINUTE;

/** The most kept at once (a sanity cap, not a plan limit). */
const MAX_REQUESTS = 10_000;

const hex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function hashToken(token: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

/** A confirm link's secret as newToken makes it (checked before it's put on the page). */
export function isConfirmToken(value: string | null): value is string {
  return value !== null && /^[A-Za-z0-9_-]{32}$/u.test(value);
}

/** The form's fields: the address and Cloudflare's token. */
async function askedFields(request: Request): Promise<{ email: unknown; token: unknown }> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    return { email: body?.email, token: body?.turnstile };
  }
  // The page's form sent without its script.
  const form = await request.formData().catch(() => null);
  return { email: form?.get("email"), token: form?.get("cf-turnstile-response") };
}

/**
 * Keeps the address, unconfirmed, and emails its confirm link (`confirmUrl` builds it from the
 * link's secret); answers what the page says. An address already confirmed gets no email.
 */
export async function askForInvite(
  env: Env,
  input: { email: unknown; token: unknown },
  ip: string,
  confirmUrl: (token: string) => string,
  now = new Date(),
): Promise<AskResult> {
  const db = database(env.DB);
  if (!(await withinRateLimit(db, `invite-request:${ip}`, ASK_TRIES, now.getTime()))) {
    return "busy";
  }
  if (!(await readSetting(db, "invite_requests_open"))) return "closed";
  const email = normalizeEmail(input.email);
  if (!email) return "invalid";
  if ((await checkTurnstile(env, input.token, ip === "unknown" ? undefined : ip)) === "failed") {
    return "robot";
  }

  const existing = await db
    .select()
    .from(inviteRequest)
    .where(eq(inviteRequest.email, email))
    .get();
  if (existing?.confirmedAt) return "check";
  if (
    existing?.confirmSentAt &&
    now.getTime() - existing.confirmSentAt.getTime() < CONFIRM_EMAIL_GAP
  ) {
    return "check";
  }
  if (!existing) {
    const kept = await db.select({ n: count() }).from(inviteRequest).get();
    if ((kept?.n ?? 0) >= MAX_REQUESTS) return "check";
  }

  const token = newToken();
  const confirmTokenHash = await hashToken(token);
  // One statement either way, and only if nobody confirmed or sent meanwhile: a new address, or
  // a fresh link for one still unconfirmed (the older link stops working).
  const claimed = existing
    ? await db
        .update(inviteRequest)
        .set({ confirmTokenHash, confirmSentAt: now })
        .where(
          and(
            eq(inviteRequest.id, existing.id),
            isNull(inviteRequest.confirmedAt),
            existing.confirmSentAt
              ? eq(inviteRequest.confirmSentAt, existing.confirmSentAt)
              : isNull(inviteRequest.confirmSentAt),
          ),
        )
        .returning({ id: inviteRequest.id })
        .all()
    : await db
        .insert(inviteRequest)
        .values({
          id: crypto.randomUUID(),
          email,
          createdAt: now,
          confirmTokenHash,
          confirmSentAt: now,
        })
        .onConflictDoNothing({ target: inviteRequest.email })
        .returning({ id: inviteRequest.id })
        .all();
  if (claimed.length === 0) return "check";

  try {
    await createEmailSender(env)({
      ...inviteRequestConfirmEmail(email, confirmUrl(token), CONFIRM_DAYS),
      kind: "invite_request_confirm",
      userId: null,
    });
  } catch (error) {
    console.error("Confirm-your-address email not sent", error);
  }
  return "check";
}

/** Uses a confirm link: the address is on the list if the link is its newest and still works. */
export async function confirmInviteRequest(
  db: Database,
  token: unknown,
  now = new Date(),
): Promise<ConfirmResult> {
  if (typeof token !== "string" || !isConfirmToken(token)) return "expired";
  const hash = await hashToken(token);
  const confirmed = await db
    .update(inviteRequest)
    .set({ confirmedAt: now, confirmTokenHash: null })
    .where(
      and(
        eq(inviteRequest.confirmTokenHash, hash),
        isNull(inviteRequest.confirmedAt),
        sql`${inviteRequest.confirmSentAt} > ${now.getTime() - CONFIRM_DAYS * DAY}`,
      ),
    )
    .returning({ id: inviteRequest.id })
    .all();
  return confirmed.length > 0 ? "yes" : "expired";
}

/** The hourly job: addresses whose confirm link was never used, once it has stopped working. */
export async function removeUnconfirmedInviteRequests(db: Database, now = new Date()) {
  const removed = await db
    .delete(inviteRequest)
    .where(
      and(
        isNull(inviteRequest.confirmedAt),
        lt(inviteRequest.createdAt, new Date(now.getTime() - CONFIRM_DAYS * DAY)),
        or(
          isNull(inviteRequest.confirmSentAt),
          lt(inviteRequest.confirmSentAt, new Date(now.getTime() - CONFIRM_DAYS * DAY)),
        ),
      ),
    )
    .returning({ id: inviteRequest.id })
    .all();
  return removed.length;
}

/** Where Join the beta is on this address: "" on the front page's own, "/site" under the app's. */
const sitePath = (onHost: boolean) => (onHost ? "" : "/site");

/**
 * POST to the front page's address (worker/site/site.ts, past its Access check): JSON
 * `{email, turnstile}` answers `{result}`; the form sent without the page's script goes back to
 * Join the beta, which then says how it came out.
 */
export async function inviteRequestRoute(
  c: Context<{ Bindings: Env }>,
  onHost: boolean,
): Promise<Response> {
  if (c.req.method !== "POST") return c.json({ error: "not_found" }, 404);
  const json = (c.req.header("content-type") ?? "").includes("application/json");
  const origin = new URL(c.req.url).origin;
  const result = await askForInvite(
    c.env,
    await askedFields(c.req.raw),
    c.req.header("cf-connecting-ip") ?? "unknown",
    (token) => `${origin}${sitePath(onHost)}/join?confirm=${token}#confirm`,
  );
  if (json) {
    const status =
      result === "busy" ? 429 : result === "invalid" ? 400 : result === "robot" ? 403 : 200;
    return c.json({ result }, status);
  }
  return c.redirect(`${sitePath(onHost)}/join?asked=${result}#ask`, 303);
}

/** The confirm link's button: a plain form, so opening the link alone (a mail scanner) does nothing. */
export async function confirmRoute(
  c: Context<{ Bindings: Env }>,
  onHost: boolean,
): Promise<Response> {
  if (c.req.method !== "POST") return c.json({ error: "not_found" }, 404);
  const db = database(c.env.DB);
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  const form = await c.req.raw.formData().catch(() => null);
  const result = (await withinRateLimit(db, `invite-confirm:${ip}`, CONFIRM_TRIES, Date.now()))
    ? await confirmInviteRequest(db, form?.get("token"))
    : "expired";
  return c.redirect(`${sitePath(onHost)}/join?confirmed=${result}#confirm`, 303);
}

// ---------------------------------------------------------------------------------------------
// For admins: the list, open or closed, sending invites, Mark invited, and Remove (someone asking
// to be taken off). Each change is recorded in the audit log first, by the requests' ids only:
// never an address, since the log is kept for good and a removed address must be gone.
// ---------------------------------------------------------------------------------------------

export const adminInviteRequestRoutes = new Hono<{
  Bindings: Env;
  Variables: { admin: AdminContext };
}>();

adminInviteRequestRoutes.use("/invite-requests", requireAdmin);
adminInviteRequestRoutes.use("/invite-requests/*", requireAdmin);

type Row = typeof inviteRequest.$inferSelect;

function statusOf(row: Row, joined: boolean): InviteRequestStatus {
  if (joined) return "joined";
  if (row.invitedAt) return "invited";
  return row.confirmedAt ? "waiting" : "unconfirmed";
}

function toAdmin(row: Row, joined: boolean, inviteCode: string | null): AdminInviteRequest {
  return {
    id: row.id,
    email: row.email,
    createdAt: row.createdAt.toISOString(),
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    invitedAt: row.invitedAt ? row.invitedAt.toISOString() : null,
    inviteCode,
    status: statusOf(row, joined),
  };
}

/** The requests with whether an account uses each address and the code each was sent. */
async function listRequests(db: Database, ids?: string[]): Promise<AdminInviteRequest[]> {
  const rows = await db
    .select({ row: inviteRequest, userId: user.id, code: promoCode.code })
    .from(inviteRequest)
    .leftJoin(user, eq(user.email, inviteRequest.email))
    .leftJoin(promoCode, eq(promoCode.id, inviteRequest.inviteCodeId))
    .where(ids ? inArray(inviteRequest.id, ids) : undefined)
    .orderBy(desc(inviteRequest.createdAt))
    .limit(ids ? MAX_INVITES_AT_ONCE : 2000);
  return rows.map(({ row, userId, code }) => toAdmin(row, userId !== null, code));
}

async function oneRequest(db: Database, id: string): Promise<AdminInviteRequest | null> {
  return (await listRequests(db, [id]))[0] ?? null;
}

adminInviteRequestRoutes.get("/invite-requests", async (c) => {
  const db = c.var.admin.db;
  const answer: AdminInviteRequests = {
    open: await readSetting(db, "invite_requests_open"),
    requests: await listRequests(db),
  };
  return c.json(answer);
});

adminInviteRequestRoutes.put("/invite-requests/open", async (c) => {
  const admin = c.var.admin;
  const body = (await c.req.json().catch(() => null)) as { open?: unknown } | null;
  if (typeof body?.open !== "boolean") return c.json({ error: "invalid_setting" }, 400);
  const before = await readSetting(admin.db, "invite_requests_open");
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "setting.changed",
      details: { key: "invite_requests_open", from: before, to: body.open },
    },
    c.req.raw,
  );
  await writeSetting(admin.db, "invite_requests_open", body.open, admin.userId);
  return c.json({ open: body.open });
});

/** Codes that can go in an invite now: they allow sign-up, work and have room. */
async function inviteCodes(db: Database, now: Date): Promise<InviteCodeChoice[]> {
  const codes = await db
    .select()
    .from(promoCode)
    .where(and(eq(promoCode.allowsSignUp, true), isNull(promoCode.disabledAt)))
    .orderBy(desc(promoCode.createdAt));
  return codes
    .filter((code) => codeProblem(code, now, { forSignUp: true }) === null)
    .map((code) => ({
      id: code.id,
      code: code.code,
      label: code.label,
      left: code.maxUses === null ? null : code.maxUses - code.uses,
    }));
}

adminInviteRequestRoutes.get("/invite-requests/codes", async (c) =>
  c.json(await inviteCodes(c.var.admin.db, new Date())),
);

/**
 * Send invites: `{ids, codeId}`. Each confirmed address with no account gets an email with the
 * code and a link to sign up with it, and is marked invited with that code. Refused when the code
 * can't be used for sign-up now or hasn't a use left for each.
 */
adminInviteRequestRoutes.post("/invite-requests/send", async (c) => {
  const admin = c.var.admin;
  const body = (await c.req.json().catch(() => null)) as { ids?: unknown; codeId?: unknown } | null;
  const ids = Array.isArray(body?.ids)
    ? [...new Set(body.ids.filter((id): id is string => typeof id === "string"))]
    : [];
  if (ids.length === 0 || ids.length > MAX_INVITES_AT_ONCE || typeof body?.codeId !== "string") {
    return c.json({ error: "invalid_request" }, 400);
  }
  const now = new Date();
  const code = (await inviteCodes(admin.db, now)).find((choice) => choice.id === body.codeId);
  if (!code) return c.json({ error: "code_not_usable" }, 400);

  const offered = (await listRequests(admin.db, ids)).filter(
    (request) => request.status === "waiting" || request.status === "invited",
  );
  if (offered.length === 0) return c.json({ error: "nobody_to_invite" }, 400);
  if (code.left !== null && code.left < offered.length) {
    return c.json({ error: "not_enough_uses", left: code.left }, 400);
  }

  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "invite_request.invites_sent",
      details: { ids: offered.map((request) => request.id), codeId: code.id },
    },
    c.req.raw,
  );
  const send = createEmailSender(c.env);
  const signUpUrl = `${appOrigin(c.env, c.req.raw)}/sign-up?code=${encodeURIComponent(code.code)}`;
  const sent: string[] = [];
  const failed: string[] = [];
  for (const request of offered) {
    try {
      await send({
        ...betaInviteEmail(request.email, code.code, signUpUrl),
        kind: "beta_invite",
        userId: null,
      });
      sent.push(request.id);
    } catch (error) {
      console.error("Beta invite email not sent", error);
      failed.push(request.id);
    }
  }
  if (sent.length > 0) {
    await admin.db
      .update(inviteRequest)
      .set({ invitedAt: now, inviteCodeId: code.id })
      .where(and(inArray(inviteRequest.id, sent), isNotNull(inviteRequest.confirmedAt)));
  }
  const result: SendInvitesResult = { sent: sent.length, failed };
  return c.json(result);
});

adminInviteRequestRoutes.post("/invite-requests/:id/invited", async (c) => {
  const admin = c.var.admin;
  const id = c.req.param("id");
  const row = await admin.db.select().from(inviteRequest).where(eq(inviteRequest.id, id)).get();
  if (!row) return c.json({ error: "not_found" }, 404);
  const body = (await c.req.json().catch(() => null)) as { invited?: unknown } | null;
  const invited = body?.invited !== false;
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: invited ? "invite_request.invited" : "invite_request.not_invited",
      details: { id },
    },
    c.req.raw,
  );
  await admin.db
    .update(inviteRequest)
    .set(invited ? { invitedAt: new Date() } : { invitedAt: null, inviteCodeId: null })
    .where(eq(inviteRequest.id, id));
  return c.json(await oneRequest(admin.db, id));
});

adminInviteRequestRoutes.delete("/invite-requests/:id", async (c) => {
  const admin = c.var.admin;
  const id = c.req.param("id");
  const row = await admin.db.select().from(inviteRequest).where(eq(inviteRequest.id, id)).get();
  if (!row) return c.json({ error: "not_found" }, 404);
  await recordAdminAction(
    c.env,
    { adminUserId: admin.userId, action: "invite_request.removed", details: { id } },
    c.req.raw,
  );
  await admin.db.delete(inviteRequest).where(eq(inviteRequest.id, id));
  return c.json({ ok: true });
});
