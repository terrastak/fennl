import { desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { SharedFileReason, SharedFileView } from "../../shared/sharedFiles";
import { appOrigin } from "../admin/accountRoutes";
import { recordAdminAction } from "../admin/audit";
import { requireAdmin, type AdminContext } from "../admin/requireAdmin";
import { sharedFile, user } from "../db/schema";
import { createEmailSender } from "../email/email";
import { fileSupportedEmail } from "../email/templates";

// The admin console's Records › Shared files (U55 part 1, owner's choices 2026-12-08): files people
// sent because Fennl couldn't read them. Download (audited), Delete (audited, gone from R2 for
// good) and Added to Fennl (audited; emails the person that Fennl reads files like it now). The
// audit log names the file by its id only: file names can say personal things, and the log is
// kept for good.

export const adminSharedFileRoutes = new Hono<{
  Bindings: Env;
  Variables: { admin: AdminContext };
}>();

adminSharedFileRoutes.use("/shared-files", requireAdmin);
adminSharedFileRoutes.use("/shared-files/*", requireAdmin);

/** At most this many listed, newest first (sent files are capped at 10 a person a day). */
const LIST_MAX = 500;

adminSharedFileRoutes.get("/shared-files", async (c) => {
  const rows = await c.var.admin.db
    .select({
      id: sharedFile.id,
      fileName: sharedFile.fileName,
      contentType: sharedFile.contentType,
      bytes: sharedFile.bytes,
      reason: sharedFile.reason,
      appName: sharedFile.appName,
      createdAt: sharedFile.createdAt,
      addedAt: sharedFile.addedAt,
      userId: sharedFile.userId,
      email: user.email,
      name: user.name,
    })
    .from(sharedFile)
    .leftJoin(user, eq(user.id, sharedFile.userId))
    .orderBy(desc(sharedFile.createdAt))
    .limit(LIST_MAX)
    .all();
  const files: SharedFileView[] = rows.map((row) => ({
    ...row,
    reason: row.reason as SharedFileReason,
    createdAt: row.createdAt.getTime(),
    addedAt: row.addedAt ? row.addedAt.getTime() : null,
  }));
  return c.json({ files });
});

const find = (admin: AdminContext, id: string) =>
  admin.db.select().from(sharedFile).where(eq(sharedFile.id, id)).get();

/** A file name safe for a Content-Disposition header, with the real name alongside. */
function disposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

adminSharedFileRoutes.get("/shared-files/:id/download", async (c) => {
  const admin = c.var.admin;
  const row = await find(admin, c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "shared_file.downloaded",
      targetUserId: row.userId,
      details: { id: row.id },
    },
    c.req.raw,
  );
  const object = await c.env.IMAGES.get(row.r2Key);
  if (!object) return c.json({ error: "gone" }, 410);
  return new Response(object.body, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": disposition(row.fileName),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
});

adminSharedFileRoutes.delete("/shared-files/:id", async (c) => {
  const admin = c.var.admin;
  const row = await find(admin, c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "shared_file.deleted",
      targetUserId: row.userId,
      details: { id: row.id },
    },
    c.req.raw,
  );
  await c.env.IMAGES.delete(row.r2Key);
  await admin.db.delete(sharedFile).where(eq(sharedFile.id, row.id));
  return c.body(null, 204);
});

/** Its kind now works in Fennl: marked once, and the person is told by email. */
adminSharedFileRoutes.post("/shared-files/:id/added", async (c) => {
  const admin = c.var.admin;
  const row = await find(admin, c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.addedAt) return c.json({ error: "already_added" }, 409);
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "shared_file.added",
      targetUserId: row.userId,
      details: { id: row.id },
    },
    c.req.raw,
  );
  const addedAt = new Date();
  const [marked] = await admin.db
    .update(sharedFile)
    .set({ addedAt, addedBy: admin.userId })
    .where(eq(sharedFile.id, row.id))
    .returning({ id: sharedFile.id });
  if (!marked) return c.json({ error: "not_found" }, 404);
  const person = await admin.db
    .select({ email: user.email, name: user.name })
    .from(user)
    .where(eq(user.id, row.userId))
    .get();
  let emailed = false;
  if (person) {
    try {
      await createEmailSender(c.env)({
        ...fileSupportedEmail(person, row.fileName, row.createdAt, appOrigin(c.env, c.req.raw)),
        kind: "file_supported",
        userId: row.userId,
      });
      emailed = true;
    } catch (error) {
      console.error("File supported email not sent", error);
    }
  }
  return c.json({ addedAt: addedAt.getTime(), emailed });
});
