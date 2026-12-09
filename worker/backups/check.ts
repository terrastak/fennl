import { BACKUP_RULES } from "../../shared/backups";
import type { Database } from "../db/client";
import { createEmailSender } from "../email/email";
import { ownerNoticeEmail } from "../email/templates";
import { readText, writeText } from "../settings/settings";
import {
  currentTables,
  fingerprintOf,
  nightlyBackups,
  readBackup,
  removeBackupsOfGoneAccounts,
  type NightState,
} from "./copy";
import { compareTables } from "./restore";

// The hourly job's part in backups (H3): tonight's copies, the copies of accounts that are gone,
// and once a month a check that the copies read back (Leaning, 2026-12-09: besides one restore
// drill by hand before the beta). The check reads back each account's newest copy (up to
// CHECK_MAX, those checked longest ago first); where the account hasn't changed since, comparing
// it with the account must find nothing different, which also tests what a restore compares. The
// owner is emailed when a night's copies fail or the check finds a problem.

const CHECK_MAX = 200;

/** The run the monthly check happens in: the 2nd of each month, two hours after copies start. */
export function isBackupCheckRun(scheduledTime: number): boolean {
  const d = new Date(scheduledTime);
  return d.getUTCDate() === 2 && d.getUTCHours() === (BACKUP_RULES.hourUtc + 2) % 24;
}

async function tellOwner(env: Env, subject: string, lines: string[]) {
  if (!env.ADMIN_ALERT_EMAIL) return;
  try {
    await createEmailSender(env)({
      ...ownerNoticeEmail(env.ADMIN_ALERT_EMAIL, subject, lines),
      kind: "owner_notice",
      userId: null,
    });
  } catch (error) {
    console.error("Couldn't email the backup notice", error);
  }
}

function parsed<T>(text: string | null): T | null {
  try {
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

/** Tonight's copies, carried on from where the last hour stopped. */
export async function backupsHour(db: Database, env: Env, now = Date.now()) {
  const before = parsed<NightState>(await readText(db, "backup_last_night"));
  const state = await nightlyBackups(db, env.BACKUPS, before, now);
  if (state.failed > 0 && !state.emailed) {
    state.emailed = true;
    await tellOwner(env, "Fennl: some backups failed", [
      `Tonight's copy of ${state.failed} account${state.failed === 1 ? "" : "s"} couldn't be made or didn't read back whole.`,
      "Their earlier copies are kept. The Worker's logs say why; Records › Backups in the admin console shows the night.",
    ]);
  }
  await writeText(db, "backup_last_night", JSON.stringify(state), null);
  await removeBackupsOfGoneAccounts(db, env.BACKUPS);
  return state;
}

/** The monthly check. Returns the problems found. */
export async function checkBackups(db: Database, env: Env, now = Date.now()) {
  const { results } = await db.$client
    .prepare(
      `select b.id, b.user_id, b.r2_key, b.fingerprint from account_backup b
        where b.taken_at = (select max(taken_at) from account_backup n where n.user_id = b.user_id)
        order by coalesce(b.checked_at, 0) limit ${CHECK_MAX}`,
    )
    .all<{ id: string; user_id: string; r2_key: string; fingerprint: string }>();
  const problems: string[] = [];
  for (const copy of results) {
    try {
      const data = await readBackup(env.BACKUPS, copy.r2_key);
      if (!data) throw new Error("the copy is missing from storage");
      if (data.fingerprint === (await fingerprintOf(db, copy.user_id))) {
        const differences = compareTables(data.tables, await currentTables(db, copy.user_id), 0);
        const count =
          differences.deleted.length +
          differences.changed.length +
          differences.added.length +
          differences.otherDifferences;
        if (count > 0) throw new Error(`unchanged since the copy, yet ${count} differences found`);
      }
      await db.$client
        .prepare(`update account_backup set checked_at = ?1 where id = ?2`)
        .bind(now, copy.id)
        .run();
    } catch (error) {
      problems.push(`Account ${copy.user_id}: ${error instanceof Error ? error.message : error}`);
    }
  }
  await writeText(
    db,
    "backup_last_check",
    JSON.stringify({ at: now, checked: results.length, problems }),
    null,
  );
  if (problems.length > 0) {
    await tellOwner(env, "Fennl: the monthly backup check found problems", [
      `${problems.length} of ${results.length} copies checked had a problem:`,
      ...problems.slice(0, 20),
    ]);
  }
  return problems;
}
