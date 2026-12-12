import { liveStatusText, statusText, statusTone } from "./status";
import styles from "./sync.module.css";
import { useSyncStatus } from "./useSync";

/** On the live app (owner's choice 2026-12-12): only "Offline", its place kept while it's hidden. */
const LIVE = typeof __LIVE_APP__ === "boolean" && __LIVE_APP__;

/**
 * "Saved to cloud", "2 changes waiting"...: shown in the app's frame (phase C4). On the live app
 * only "Offline" shows; its words keep their place, unseen, the rest of the time, so nothing
 * beside them moves when it comes and goes (pages don't jump, U29).
 */
export function SyncStatusLine({ className }: { className?: string | undefined }) {
  const status = useSyncStatus();
  if (LIVE) {
    const text = liveStatusText(status);
    return (
      <p
        className={`${styles.status} ${className ?? ""}`}
        data-sync-status=""
        aria-hidden={text ? undefined : true}
        style={text ? undefined : { visibility: "hidden" }}
      >
        <span className={styles.dot} data-tone="waiting" aria-hidden="true" />
        Offline
      </p>
    );
  }
  return (
    <p className={`${styles.status} ${className ?? ""}`} data-sync-status="">
      <span className={styles.dot} data-tone={statusTone(status)} aria-hidden="true" />
      {statusText(status)}
    </p>
  );
}
