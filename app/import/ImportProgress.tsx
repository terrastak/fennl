import { useEffect, useState } from "react";
import recipes from "../recipes/recipes.module.css";
import { Link } from "../router";
import styles from "./import.module.css";
import type { PaprikaProgress } from "./paprikaImport";
import { timeLeft } from "./paprikaText";
import { cancelPaprikaRun, dismissPaprikaRun, usePaprikaRun } from "./paprikaRun";
import { resultText, timingText } from "./paprikaText";

// The Paprika import's progress at the bottom of every page (U30, owner's choice 2026-12-01):
// how many recipes and photos are in, about how long is left, and Cancel; then what it did, until
// put away. It sits with the sync notices, held at the bottom of the window over the page, and
// keeps the same lines from start to finish, so nothing on it or the page moves.

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** What's in so far: "412 of 827 recipes · 120 of 850 photos". */
function counts(progress: PaprikaProgress): string {
  const parts = [
    `${progress.recipes.done.toLocaleString()} of ${plural(progress.recipes.total, "recipe")}`,
  ];
  if (progress.photos.total > 0) {
    parts.push(
      `${progress.photos.done.toLocaleString()} of ${plural(progress.photos.total, "photo")}`,
    );
  }
  return parts.join(" · ");
}

export function ImportProgress() {
  const run = usePaprikaRun();
  const [now, setNow] = useState(() => Date.now());
  const running = run !== null && run.result === null;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  if (!run) return null;

  if (run.result) {
    return (
      <div className={styles.importBar} role="status">
        <p className={styles.importBarTitle}>Paprika import</p>
        <p className={styles.importBarText}>
          {resultText(run.result)}
          {timingText(run.result) ? (
            <span className={styles.importBarTiming}>{timingText(run.result)}</span>
          ) : null}
        </p>
        <div className={styles.importBarActions}>
          <Link href="/" className={styles.importBarLink}>
            See your recipes
          </Link>
          <button
            type="button"
            className={`${recipes.secondary} ${styles.plain}`}
            onClick={dismissPaprikaRun}
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const { progress } = run;
  const total = progress.recipes.total + progress.photos.total;
  const done = progress.recipes.done + progress.photos.done;
  const left = timeLeft(progress, now - run.stageStartedAt);
  return (
    <div className={styles.importBar}>
      <p className={styles.importBarTitle} id="import-bar-title">
        {run.cancelling ? "Stopping the Paprika import…" : "Importing from Paprika"}
      </p>
      <progress
        className={styles.importBarMeter}
        aria-labelledby="import-bar-title"
        max={Math.max(total, 1)}
        value={progress.stage === "finishing" ? Math.max(total, 1) : done}
      />
      <p className={styles.importBarText} aria-live="polite">
        {counts(progress)}
        <span className={styles.importBarLeft}>
          {progress.note ?? left}
          {/* Keeps the line's height while there's nothing to say yet. */}
          {" "}
        </span>
      </p>
      <p className={styles.importBarHint}>
        You can use Fennl meanwhile. Keep this tab open; if it closes, choose the file again to
        carry on.
      </p>
      <div className={styles.importBarActions}>
        <button
          type="button"
          className={`${recipes.secondary} ${styles.plain}`}
          disabled={run.cancelling}
          onClick={cancelPaprikaRun}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
