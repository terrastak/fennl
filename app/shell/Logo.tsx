import { useId } from "react";
import { logoDrawing, LOGO_STOPS } from "../../shared/logo";
import styles from "./Logo.module.css";

/**
 * Fennl's mark (the owner's logo, U74), `size` pixels tall, in the colour scheme's own gradient.
 * Always beside words that say the same thing.
 */
export function LogoMark({ size = 38 }: { size?: number }) {
  const id = useId();
  const { viewBox, width, bottom, paths } = logoDrawing(size);
  return (
    <svg
      className={styles.mark}
      width={width}
      height={size}
      viewBox={viewBox}
      aria-hidden="true"
      focusable="false"
    >
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={bottom}>
        {LOGO_STOPS.map(({ offset, color }) => (
          <stop key={offset} offset={offset} style={{ stopColor: `var(${color})` }} />
        ))}
      </linearGradient>
      <g fill={`url(#${id})`}>
        {paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}

/** `compact`: the phone's top bar, a little smaller (U17 mockup) so the status fits beside it. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className={compact ? `${styles.logo} ${styles.compact}` : styles.logo}>
      <LogoMark size={compact ? 32 : 38} />
      <span className={styles.wordmark}>Fennl</span>
    </span>
  );
}
