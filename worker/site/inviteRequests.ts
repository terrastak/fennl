import { count, desc, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { normalizeEmail } from "../../shared/email";
import type { AdminInviteRequest, AskResult } from "../../shared/inviteRequests";
import { recordAdminAction } from "../admin/audit";
import { requireAdmin, type AdminContext } from "../admin/requireAdmin";
import { database } from "../db/client";
import { inviteRequest } from "../db/schema";
import { withinRateLimit } from "../rateLimit";

/**
 * Ask for an invite (U57, owner's choice 2026-12-10): the front page's Join the beta keeps the
 * address of someone without a code, for an invite later. The same answer whether or not the
 * address was already there, so the page can't tell anyone who asked.
 */

/** Five tries an hour from one connection: plenty for a typo, too few to fill the list. */
const ASK_TRIES = { max: 5, windowMs: 60 * 60 * 1000 };

/** The most kept at once (a sanity cap, not a plan limit). */
const MAX_REQUESTS = 10_000;

async function askedEmail(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
    return body?.email;
  }
  // The page's form sent without its script.
  const form = await request.formData().catch(() => null);
  return form?.get("email");
}

/** Keeps the address once; answers what happened. */
export async function askForInvite(
  db: ReturnType<typeof database>,
  input: unknown,
  ip: string,
  now = new Date(),
): Promise<AskResult> {
  if (!(await withinRateLimit(db, `invite-request:${ip}`, ASK_TRIES, now.getTime()))) {
    return "busy";
  }
  const email = normalizeEmail(input);
  if (!email) return "invalid";
  const kept = await db.select({ n: count() }).from(inviteRequest).get();
  if ((kept?.n ?? 0) >= MAX_REQUESTS) return "yes";
  await db
    .insert(inviteRequest)
    .values({ id: crypto.randomUUID(), email, createdAt: now })
    .onConflictDoNothing({ target: inviteRequest.email });
  return "yes";
}

/**
 * POST to the front page's address (worker/site/site.ts, past its Access check): JSON
 * `{email}` answers `{result}`; the form sent without the page's script goes back to Join the
 * beta, which then says how it came out.
 */
export async function inviteRequestRoute(
  c: Context<{ Bindings: Env }>,
  onHost: boolean,
): Promise<Response> {
  if (c.req.method !== "POST") return c.json({ error: "not_found" }, 404);
  const json = (c.req.header("content-type") ?? "").includes("application/json");
  const result = await askForInvite(
    database(c.env.DB),
    await askedEmail(c.req.raw),
    c.req.header("cf-connecting-ip") ?? "unknown",
  );
  if (json) {
    const status = result === "busy" ? 429 : result === "invalid" ? 400 : 200;
    return c.json({ result }, status);
  }
  return c.redirect(`${onHost ? "" : "/site"}/join?asked=${result}#ask`, 303);
}

// ---------------------------------------------------------------------------------------------
// For admins: the list, Mark invited, and Remove (someone asking to be taken off). Each change is
// recorded in the audit log first, by the request's id only: never the address, since the log
// is kept for good and a removed address must be gone.
// ---------------------------------------------------------------------------------------------

export const adminInviteRequestRoutes = new Hono<{
  Bindings: Env;
  Variables: { admin: AdminContext };
}>();

adminInviteRequestRoutes.use("/invite-requests", requireAdmin);
adminInviteRequestRoutes.use("/invite-requests/*", requireAdmin);

function toAdmin(row: typeof inviteRequest.$inferSelect): AdminInviteRequest {
  return {
    id: row.id,
    email: row.email,
    createdAt: row.createdAt.toISOString(),
    invitedAt: row.invitedAt ? row.invitedAt.toISOString() : null,
  };
}

adminInviteRequestRoutes.get("/invite-requests", async (c) => {
  const rows = await c.var.admin.db
    .select()
    .from(inviteRequest)
    .orderBy(desc(inviteRequest.createdAt))
    .limit(1000);
  return c.json(rows.map(toAdmin));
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
  const invitedAt = invited ? new Date() : null;
  await admin.db.update(inviteRequest).set({ invitedAt }).where(eq(inviteRequest.id, id));
  return c.json(toAdmin({ ...row, invitedAt }));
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
