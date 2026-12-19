import { ImportProgress } from "../import/ImportProgress";
import { usePaprikaRun } from "../import/paprikaRun";
import { HELD_TEXT } from "../limits/limitText";
import { Link } from "../router";
import { HistoryFullCard } from "./HistoryFullCard";
import { usePageNotices } from "./pageNotices";
import styles from "./sync.module.css";
import { useSyncStatus } from "./useSync";
import { useNewVersion } from "./version";

const reload = () => window.location.reload();

/**
 * Notices on every page when syncing needs the person (phase C4): a newer release to load,
 * editing paused without a connection (plans without offline editing), new recipes waiting for
 * room under the plan's limits (phase C11), signed out, or a browser that can't keep a copy. They
 * come after the page and stay at the bottom of the window, over it, so one appearing never moves
 * the page (U29, owner's rule 2026-11-30); at the page's end they sit below it, covering nothing.
 * A page's own notices (a choice that couldn't be saved, `usePageNotice`) come after Fennl's.
 *
 * Two or more stack, the most urgent first (owner's choice 2026-12-08): signed out, a new version,
 * then the rest, a Paprika import's bar last, nearest the window's bottom edge.
 */
export function SyncNotices() {
  const status = useSyncStatus();
  const newVersion = useNewVersion();
  const pageNotices = usePageNotices();
  // A Paprika import under way shows here too, last (U30; nearest the bottom since 2026-12-08).
  const importing = usePaprikaRun() !== null;
  const notices: { key: string; text: string; action?: string; href?: string }[] = [];

  if (status.phase === "signed_out") {
    notices.push({
      key: "signed-out",
      text: "This browser was signed out.",
      action: "Sign in again",
    });
  }
  if (newVersion || status.phase === "upgrade") {
    notices.push({
      key: "version",
      text: "A new version of Fennl is ready.",
      action: "Reload to update",
    });
  }
  if (status.phase === "unavailable") {
    notices.push({
      key: "unavailable",
      text: "This browser can’t keep a copy of your recipes, so they can’t be shown here. A normal (not private) window, or another browser, should work.",
    });
  }
  if (!status.offlineEnabled && status.phase === "offline") {
    notices.push({
      key: "offline",
      text: "You’re offline. Editing is paused until you’re back online, so nothing gets lost.",
    });
  }
  if (!status.offlineEnabled && status.phase === "waiting") {
    notices.push({
      key: "waiting",
      text: "Your last change hasn’t reached your account yet. Editing is paused while Fennl keeps trying.",
    });
  }
  if (status.held > 0) {
    notices.push({ key: "held", text: HELD_TEXT, href: "/settings/plan" });
  }
  // A page's notice joins the one saying editing is paused, when that shows: one notice over the
  // page rather than two (on a phone two could cover the controls just tapped).
  const paused = notices.find((notice) => notice.key === "offline" || notice.key === "waiting");
  for (const notice of pageNotices) {
    if (paused && notice.whilePaused) paused.text += ` ${notice.whilePaused}`;
    else notices.push({ key: notice.key, text: notice.text });
  }
  if (notices.length === 0 && !importing && status.historyFull.length === 0) return null;

  return (
    <div className={`${styles.notices} ${styles.heldNotices}`} data-held-notices>
      {notices.map((notice) => (
        <div key={notice.key} role="alert" className={styles.notice}>
          <p>{notice.text}</p>
          {notice.action ? (
            <button type="button" onClick={reload}>
              {notice.action}
            </button>
          ) : null}
          {notice.href ? <Link href={notice.href}>Usage and limits</Link> : null}
        </div>
      ))}
      <HistoryFullCard recipeIds={status.historyFull} />
      <ImportProgress />
    </div>
  );
}
