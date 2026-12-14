import type { CSSProperties } from "react";
import placeholder from "./listPlaceholder.module.css";
import listStyles from "./list.module.css";
import rowStyles from "./listRows.module.css";
import styles from "./recipes.module.css";

// While the recipe list is still being read (owner's request 2026-12-14: never "Your recipe box
// is empty" while the recipes are on their way), quiet cards or rows of the real ones' size, so
// the recipes take their place without anything moving. They fade in only after a moment, so a
// list read in a blink never shows them.

/** Title widths, so the placeholders don't look like a pattern. */
const WIDTHS = ["72%", "58%", "84%", "64%", "76%", "52%", "68%", "80%", "60%", "70%", "56%", "78%"];

export function ListPlaceholder({
  view,
  wide,
  lettered,
}: {
  view: "cards" | "list";
  wide: boolean;
  /** Room for the letters down the side, as an A to Z list keeps. */
  lettered: boolean;
}) {
  const items = WIDTHS.map((width, i) => {
    const style = { "--line": width } as CSSProperties;
    return view === "list" ? (
      <li key={i}>
        <span className={rowStyles.row}>
          <span className={`${rowStyles.thumb} ${placeholder.block}`} />
          <span className={placeholder.lines}>
            <span className={placeholder.line} style={style} />
            <span className={`${placeholder.line} ${placeholder.short}`} />
          </span>
        </span>
      </li>
    ) : (
      <li key={i}>
        <span className={`${styles.card} ${placeholder.card}`}>
          <span className={`${styles.cover} ${placeholder.block}`} />
          <span className={`${styles.cardBody} ${placeholder.lines}`}>
            <span className={placeholder.line} style={style} />
            <span className={`${placeholder.line} ${placeholder.short}`} />
          </span>
        </span>
      </li>
    );
  });
  return (
    <section className={`${listStyles.results} ${placeholder.shown}`} aria-busy="true">
      <p role="status" className="visually-hidden">
        Bringing your recipes to this device…
      </p>
      <div
        className={
          lettered ? `${rowStyles.withLetters} ${wide ? "" : rowStyles.lettersRight}` : undefined
        }
      >
        {lettered && wide ? <span aria-hidden="true" /> : null}
        {view === "list" ? (
          <ul className={`${rowStyles.rows} ${wide ? rowStyles.wide : ""}`} aria-hidden="true">
            {items}
          </ul>
        ) : (
          <ul className={`${styles.grid} ${styles.twoUp}`} aria-hidden="true">
            {items}
          </ul>
        )}
      </div>
    </section>
  );
}
