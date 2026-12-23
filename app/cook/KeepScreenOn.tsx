import styles from "./keepScreenOn.module.css";
import type { ScreenOn } from "./useKeepScreenOn";

// "Keep screen on" (U71, owner's choices 2026-12-23): a switch on the recipe page, remembered on
// this device for every recipe, and in cook mode, where it's on each time cook mode opens. When the
// device refuses, "Not working. Why?" shows beside it, in room that is free, so nothing moves.

export function KeepScreenOn({
  screen,
  statusFirst = false,
}: {
  screen: ScreenOn;
  /** At the right-hand end of a row, "Not working" goes before the switch, so that stays put. */
  statusFirst?: boolean;
}) {
  return (
    <div className={statusFirst ? `${styles.row} ${styles.statusFirst}` : styles.row}>
      <label className={styles.label}>
        <input
          type="checkbox"
          role="switch"
          className={styles.input}
          checked={screen.on}
          onChange={(event) => screen.setOn(event.target.checked)}
        />
        <span className={styles.track} aria-hidden="true" />
        Keep screen on
      </label>
      <span className={styles.status}>
        <span role="status">{screen.why ? "Not working." : ""}</span>
        {screen.why ? (
          <button
            type="button"
            className={styles.whyButton}
            aria-expanded={screen.whyOpen}
            aria-controls={screen.whyOpen ? screen.whyId : undefined}
            onClick={() => screen.setWhyOpen(!screen.whyOpen)}
          >
            Why?
          </button>
        ) : null}
      </span>
    </div>
  );
}

/** What "Why?" opens, on a line of its own where the page has room for it. */
export function KeepScreenOnWhy({ screen, atEnd = false }: { screen: ScreenOn; atEnd?: boolean }) {
  return screen.why && screen.whyOpen ? (
    <p id={screen.whyId} className={atEnd ? `${styles.why} ${styles.whyAtEnd}` : styles.why}>
      <span>{screen.why}</span>
    </p>
  ) : null;
}
