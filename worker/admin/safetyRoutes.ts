import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import type { AdminPhoto } from "../../shared/adminAccounts";
import { SUPPORT_EMAIL } from "../../shared/contact";
import { requestDeletion } from "../account/deletion";
import { blockedImage, extensionLink, image, user } from "../db/schema";
import { createEmailSender } from "../email/email";
import { accountDeletionEmail, accountSuspendedEmail } from "../email/templates";
import { photoGraceAfterSuspension } from "../images/grace";
import { imageKey, thumbKey } from "../images/images";
import { bump, seq, type Statement } from "../sync/push";
import { appOrigin } from "./accountRoutes";
import { accountDetail, findAccount } from "./accounts";
import { recordAdminAction } from "./audit";
import { REASON_LENGTH } from "./impersonation";
import { freshPasskeyProblem, requireAdmin, type AdminContext } from "./requireAdmin";

// The admin console's safety tools (H2 part 3, owner's choices 2026-12-10, `spec.md` H2):
// Suspend account (the person can sign in only to download their recipes, or not even that when
// the admin ticks "illegal content"; an email says why when the admin ticks "Email them"; both
// unticked to start with, owner's choice 2026-12-10, changed the same day), Lift
// suspension, Delete account on request (the same 7-day wait the person gets), and the account's
// photos, each opened full size, with Remove photo (deleted, gone from its recipes, and never
// uploaded again by anyone). Every action needs the passkey again and a reason, and is in the
// admin log before anything changes. Opening an account's photos is recorded too.

export const adminSafetyRoutes = new Hono<{
  Bindings: Env;
  Variables: { admin: AdminContext };
}>();

adminSafetyRoutes.use("/accounts/:id/suspend", requireAdmin);
adminSafetyRoutes.use("/accounts/:id/unsuspend", requireAdmin);
adminSafetyRoutes.use("/accounts/:id/delete", requireAdmin);
adminSafetyRoutes.use("/accounts/:id/photos", requireAdmin);
adminSafetyRoutes.use("/accounts/:id/photos/*", requireAdmin);

/** A person told why they're suspended: at most this long. */
const MESSAGE_MAX = 1000;

async function body(request: Request): Promise<Record<string, unknown>> {
  return ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
}

function reasonOf(input: Record<string, unknown>): string | null {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  return reason.length < REASON_LENGTH.min || reason.length > REASON_LENGTH.max ? null : reason;
}

adminSafetyRoutes.post("/accounts/:id/suspend", async (c) => {
  const admin = c.var.admin;
  const reconfirm = freshPasskeyProblem(admin);
  if (reconfirm) return c.json(reconfirm, 403);
  const person = await findAccount(admin.db, c.req.param("id"));
  if (!person) return c.json({ error: "not_found" }, 404);
  if (person.role === "admin") return c.json({ error: "target_is_admin" }, 403);
  const input = await body(c.req.raw);
  const reason = reasonOf(input);
  if (!reason) return c.json({ error: "reason_required" }, 400);
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (message.length > MESSAGE_MAX) return c.json({ error: "message_too_long" }, 400);
  // Illegal content unless the admin unticked it (owner's choice 2026-12-10).
  const blocksExport = input.illegal === true;
  const email = input.email === true;
  const now = new Date();
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "account.suspended",
      targetUserId: person.id,
      reason,
      details: { blocksExport, emailed: email },
    },
    c.req.raw,
  );
  await admin.db.batch([
    admin.db
      .update(user)
      .set({ suspendedAt: now, suspensionMessage: message, suspensionBlocksExport: blocksExport })
      .where(eq(user.id, person.id)),
    // Fennl's button stops working; it connects again by itself once the suspension is lifted.
    admin.db
      .update(extensionLink)
      .set({ revokedAt: now, revokedReason: "suspended" })
      .where(and(eq(extensionLink.userId, person.id), isNull(extensionLink.revokedAt))),
  ]);
  if (email) {
    await createEmailSender(c.env)({
      ...accountSuspendedEmail(
        person.email,
        message,
        !blocksExport,
        SUPPORT_EMAIL,
        `${appOrigin(c.env, c.req.raw)}/sign-in`,
      ),
      kind: "account_suspended",
      userId: person.id,
    }).catch((error: unknown) => console.error("Suspension email not sent", error));
  }
  return c.json(await accountDetail(admin.db, person.id));
});

adminSafetyRoutes.post("/accounts/:id/unsuspend", async (c) => {
  const admin = c.var.admin;
  const reconfirm = freshPasskeyProblem(admin);
  if (reconfirm) return c.json(reconfirm, 403);
  const person = await findAccount(admin.db, c.req.param("id"));
  if (!person) return c.json({ error: "not_found" }, 404);
  const reason = reasonOf(await body(c.req.raw));
  if (!reason) return c.json({ error: "reason_required" }, 400);
  await recordAdminAction(
    c.env,
    { adminUserId: admin.userId, action: "account.unsuspended", targetUserId: person.id, reason },
    c.req.raw,
  );
  const now = new Date();
  await admin.db
    .update(user)
    .set({
      suspendedAt: null,
      suspensionMessage: null,
      suspensionBlocksExport: false,
      unsuspendedAt: now,
    })
    .where(eq(user.id, person.id));
  // Photos kept while suspended get at least 14 days more, and the person is told the date
  // (owner's choices 2026-12-13, worker/account/suspension.ts).
  await photoGraceAfterSuspension(
    admin.db,
    createEmailSender(c.env),
    person.id,
    now.getTime(),
    appOrigin(c.env, c.req.raw),
  ).catch((error: unknown) => console.error("Photo date after suspension not set", error));
  return c.json(await accountDetail(admin.db, person.id));
});

/** Delete account on request (choice 16): the same 7-day wait as the person's own. */
adminSafetyRoutes.post("/accounts/:id/delete", async (c) => {
  const admin = c.var.admin;
  const reconfirm = freshPasskeyProblem(admin);
  if (reconfirm) return c.json(reconfirm, 403);
  const person = await findAccount(admin.db, c.req.param("id"));
  if (!person) return c.json({ error: "not_found" }, 404);
  if (person.role === "admin") return c.json({ error: "target_is_admin" }, 403);
  const reason = reasonOf(await body(c.req.raw));
  if (!reason) return c.json({ error: "reason_required" }, 400);
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "account.deletion_requested",
      targetUserId: person.id,
      reason,
    },
    c.req.raw,
  );
  const result = await requestDeletion(admin.db, person.id);
  if (!result.ok) return c.json({ error: result.problem }, 409);
  await createEmailSender(c.env)({
    ...accountDeletionEmail(
      person.email,
      result.deleteAfter,
      `${appOrigin(c.env, c.req.raw)}/sign-in`,
    ),
    kind: "account_deletion",
    userId: person.id,
  }).catch((error: unknown) => console.error("Account deletion email not sent", error));
  return c.json(await accountDetail(admin.db, person.id));
});

/** The account's photos, newest first (recorded: an admin looked at them). */
adminSafetyRoutes.get("/accounts/:id/photos", async (c) => {
  const admin = c.var.admin;
  const person = await findAccount(admin.db, c.req.param("id"));
  if (!person) return c.json({ error: "not_found" }, 404);
  await recordAdminAction(
    c.env,
    { adminUserId: admin.userId, action: "photos.viewed", targetUserId: person.id },
    c.req.raw,
  );
  // Each photo's size from a recipe showing it (the viewer makes room for it before it arrives),
  // and how many recipes show it now.
  const { results: rows } = await admin.db.$client
    .prepare(
      `select i.hash, i.bytes, i.created_at as createdAt,
          max(p.width) as width, max(p.height) as height,
          count(distinct case when p.deleted_at is null then p.recipe_id end) as recipes
        from image i
        left join recipe_photo p on p.owner_user_id = i.owner_user_id and p.image_hash = i.hash
        where i.owner_user_id = ?1 and i.deleted_at is null
        group by i.hash
        order by i.created_at desc
        limit 500`,
    )
    .bind(person.id)
    .all<{
      hash: string;
      bytes: number;
      createdAt: number;
      width: number | null;
      height: number | null;
      recipes: number;
    }>();
  const photos: AdminPhoto[] = rows.map((r) => ({
    hash: r.hash,
    bytes: r.bytes,
    createdAt: new Date(r.createdAt).toISOString(),
    width: r.width ?? 0,
    height: r.height ?? 0,
    recipes: r.recipes,
  }));
  return c.json({ photos });
});

/** One of the account's photos, full size, or its small copy (`/thumb`). Never cached. */
async function servePhoto(env: Env, owner: string, hash: string, thumb: boolean) {
  const object =
    (thumb ? await env.IMAGES.get(thumbKey(owner, hash)) : null) ??
    (await env.IMAGES.get(imageKey(owner, hash)));
  if (!object) return new Response(null, { status: 404 });
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": "private, no-store",
    },
  });
}

adminSafetyRoutes.get("/accounts/:id/photos/:hash", async (c) =>
  servePhoto(c.env, c.req.param("id"), c.req.param("hash"), false),
);
adminSafetyRoutes.get("/accounts/:id/photos/:hash/thumb", async (c) =>
  servePhoto(c.env, c.req.param("id"), c.req.param("hash"), true),
);

/**
 * Remove photo: its stored copies deleted, it leaves every recipe showing it (marked deleted with
 * a new server_seq, so devices drop it at their next sync), and the same photo can't be uploaded
 * again by anyone.
 */
adminSafetyRoutes.post("/accounts/:id/photos/:hash/remove", async (c) => {
  const admin = c.var.admin;
  const reconfirm = freshPasskeyProblem(admin);
  if (reconfirm) return c.json(reconfirm, 403);
  const owner = c.req.param("id");
  const hash = c.req.param("hash");
  const row = await admin.db
    .select({ hash: image.hash })
    .from(image)
    .where(and(eq(image.ownerUserId, owner), eq(image.hash, hash)))
    .get();
  if (!row) return c.json({ error: "not_found" }, 404);
  const reason = reasonOf(await body(c.req.raw));
  if (!reason) return c.json({ error: "reason_required" }, 400);
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "photo.removed",
      targetUserId: owner,
      reason,
      details: { hash },
    },
    c.req.raw,
  );
  const now = new Date();
  const d1 = admin.db.$client;
  const { results: uses } = await d1
    .prepare(
      `select id from recipe_photo where owner_user_id = ?1 and image_hash = ?2
        and deleted_at is null`,
    )
    .bind(owner, hash)
    .all<{ id: string }>();
  if (uses.length > 0) {
    const statements: Statement[] = uses.map((u, k) => ({
      sql: `update recipe_photo set deleted_at = ?1, updated_at = ?1, server_seq = ${seq(k + 1)}
        where id = ?2`,
      params: [now.getTime(), u.id],
    }));
    statements.push(bump(uses.length));
    await d1.batch(statements.map((s) => d1.prepare(s.sql).bind(...s.params)));
  }
  await admin.db.batch([
    admin.db
      .update(image)
      .set({ deletedAt: now, purgedAt: now })
      .where(and(eq(image.ownerUserId, owner), eq(image.hash, hash))),
    admin.db
      .insert(blockedImage)
      .values({ hash, adminUserId: admin.userId, createdAt: now })
      .onConflictDoNothing(),
  ]);
  await c.env.IMAGES.delete([imageKey(owner, hash), thumbKey(owner, hash)]);
  return c.json({ removed: true, recipes: uses.length });
});
