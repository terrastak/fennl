import { Hono } from "hono";
import {
  isRestoreHow,
  type BackupComparison,
  type BackupList,
  type BackupStatus,
  type RestoreResult,
} from "../../shared/backups";
import { findAccount } from "../admin/accounts";
import { recordAdminAction } from "../admin/audit";
import { REASON_LENGTH } from "../admin/impersonation";
import { freshPasskeyProblem, requireAdmin, type AdminContext } from "../admin/requireAdmin";
import { readText } from "../settings/settings";
import { currentTables, findCopy, listCopies, readBackup } from "./copy";
import { compareTables, restoreBackup } from "./restore";

// The admin console's Restore from a backup (H3, owner's choices 2026-12-09) and Records ›
// Backups. Behind requireAdmin; a restore needs the passkey again and a reason, and is recorded in
// the audit log before anything changes. Looking at the copies isn't recorded (opening the
// account page already is).

export const adminBackupRoutes = new Hono<{
  Bindings: Env;
  Variables: { admin: AdminContext };
}>();

adminBackupRoutes.use("*", requireAdmin);

/** GET /api/admin/accounts/:id/backups: the account's copies, newest first. */
adminBackupRoutes.get("/accounts/:id/backups", async (c) => {
  const person = await findAccount(c.var.admin.db, c.req.param("id"));
  if (!person) return c.json({ error: "not_found" }, 404);
  return c.json({ copies: await listCopies(c.var.admin.db, person.id) } satisfies BackupList);
});

async function loadCopy(c: { env: Env; var: { admin: AdminContext } }, userId: string, id: string) {
  const copy = await findCopy(c.var.admin.db, userId, id);
  if (!copy) return null;
  return readBackup(c.env.BACKUPS, copy.r2_key);
}

/** GET /api/admin/accounts/:id/backups/:backupId/compare: the copy compared with now. */
adminBackupRoutes.get("/accounts/:id/backups/:backupId/compare", async (c) => {
  const userId = c.req.param("id");
  const data = await loadCopy(c, userId, c.req.param("backupId"));
  if (!data) return c.json({ error: "not_found" }, 404);
  const now = await currentTables(c.var.admin.db, userId);
  return c.json(compareTables(data.tables, now, data.takenAt) satisfies BackupComparison);
});

/** POST /api/admin/accounts/:id/backups/:backupId/restore {how, reason}. */
adminBackupRoutes.post("/accounts/:id/backups/:backupId/restore", async (c) => {
  const admin = c.var.admin;
  const reconfirm = freshPasskeyProblem(admin);
  if (reconfirm) return c.json(reconfirm, 403);
  const person = await findAccount(admin.db, c.req.param("id"));
  if (!person) return c.json({ error: "not_found" }, 404);
  const input = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (!isRestoreHow(input.how)) return c.json({ error: "invalid_how" }, 400);
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_LENGTH.min || reason.length > REASON_LENGTH.max) {
    return c.json({ error: "reason_required" }, 400);
  }
  const data = await loadCopy(c, person.id, c.req.param("backupId"));
  if (!data) return c.json({ error: "not_found" }, 404);
  const now = await currentTables(admin.db, person.id);
  const differences = compareTables(data.tables, now, data.takenAt);
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "backup.restored",
      targetUserId: person.id,
      reason,
      details: {
        how: input.how,
        backupId: c.req.param("backupId"),
        takenAt: new Date(data.takenAt).toISOString(),
        deleted: differences.deleted.length,
        changed: differences.changed.length,
        added: differences.added.length,
      },
    },
    c.req.raw,
  );
  const result = await restoreBackup(admin.db, data, now, input.how);
  return c.json(result satisfies RestoreResult);
});

/** GET /api/admin/backups: Records › Backups, how the nightly copies and the check went. */
adminBackupRoutes.get("/backups", async (c) => {
  const db = c.var.admin.db;
  const read = async (key: "backup_last_night" | "backup_last_check") => {
    try {
      const text = await readText(db, key);
      return text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const night = await read("backup_last_night");
  const check = await read("backup_last_check");
  const totals = await db.$client
    .prepare(
      `select count(distinct user_id) as accounts, count(*) as copies,
        coalesce(sum(bytes), 0) as bytes from account_backup`,
    )
    .first<{ accounts: number; copies: number; bytes: number }>();
  return c.json({
    lastNight: night
      ? {
          at: new Date(night.night as number).toISOString(),
          copied: night.copied as number,
          unchanged: night.unchanged as number,
          failed: night.failed as number,
          waiting: night.done ? 0 : (night.waiting as number),
        }
      : null,
    lastCheck: check
      ? {
          at: new Date(check.at as number).toISOString(),
          checked: check.checked as number,
          problems: check.problems as string[],
        }
      : null,
    accounts: totals?.accounts ?? 0,
    copies: totals?.copies ?? 0,
    bytes: totals?.bytes ?? 0,
  } satisfies BackupStatus);
});
