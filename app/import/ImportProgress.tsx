import { useEffect, useState } from "react";
import recipes from "../recipes/recipes.module.css";
import { Link } from "../router";
import styles from "./import.module.css";
import type { PaprikaProgress, PaprikaResult } from "./paprikaImport";
import { timeLeft } from "./paprikaText";
import { cancelPaprikaRun, dismissPaprikaRun, usePaprikaRun } from "./paprikaRun";
import { resultText } from "./paprikaText";
import { LIBRARY_APP_INFO } from "../../shared/libraryApps";

// The Paprika import's progress at the bottom of every page (U30, owner's choice 2026-12-01):
// how many recipes and photos are in, about how long is left, and Cancel; then what it did, until
// put away. It sits with the sync notices, held at the bottom of the window over the page, and
// keeps the same lines from start to finish, so nothing on it or the page moves.

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * Where "See your recipes" goes (U33, owner's choice 2026-12-01): the list showing just what this
 * import brought in or changed, or every recipe when it changed none.
 */
function recipesHref(result: PaprikaResult): string {
  const changed = result.added + result.updated + result.restored + result.photosAdded;
  return changed > 0 ? `/?import=${encodeURIComponent(result.run)}` : "/";
}

/** What has reached the account so far (U32): "412 of 827 recipes · 120 of 850 photos". */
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
  const name = LIBRARY_APP_INFO[run.app].name;

  if (run.result) {
    return (
      <div className={styles.importBar} role="status">
        <p className={styles.importBarTitle}>{name} import</p>
        <p className={styles.importBarText}>{resultText(run.result, run.app)}</p>
        <div className={styles.importBarActions}>
          <Link
            href={recipesHref(run.result)}
            className={styles.importBarLink}
            // A finished import's bar goes once its recipes are open (U33); one that stopped
            // stays, to say to choose the file again.
            onClick={run.result.stopped === null ? dismissPaprikaRun : undefined}
          >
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
        {run.cancelling ? `Stopping the ${name} import…` : `Importing from ${name}`}
      </p>
      <progress
        className={styles.importBarMeter}
        aria-labelledby="import-bar-title"
        max={Math.max(total, 1)}
        value={done}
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
