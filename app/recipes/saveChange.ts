import type { SyncChange } from "../../shared/sync";
import { activeSyncClient } from "../sync/useSync";

/** One change, saved through the outbox as every edit is; false if it couldn't be queued. */
export async function saveChange(change: SyncChange): Promise<boolean> {
  try {
    await activeSyncClient()?.save(change);
    return true;
  } catch {
    return false;
  }
}
