import icon from "../../image_assets/Fennl-Main-Icon.svg";
import small from "../../image_assets/Fennl-Favicon.svg";
import styles from "./Logo.module.css";

/**
 * Fennl's mark (the owner's logo, U74), in its own colours in every colour scheme: the navy icon,
 * or below 24 pixels the one drawn for tiny sizes. Always beside words that say the same thing.
 */
export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <img
      className={styles.mark}
      src={size < 24 ? small : icon}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
    />
  );
}

/** `compact`: the phone's top bar, a little smaller (U17 mockup) so the status fits beside it. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className={compact ? `${styles.logo} ${styles.compact}` : styles.logo}>
      <LogoMark size={compact ? 28 : 34} />
      <span className={styles.wordmark}>Fennl</span>
    </span>
  );
}
