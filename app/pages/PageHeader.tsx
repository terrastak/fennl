import type { ReactNode } from "react";
import styles from "./pages.module.css";

interface PageHeaderProps {
  title: string;
  /** Optional handwritten note tucked above the title (see docs/design/design-direction.md). */
  note?: string;
  children?: ReactNode;
  /**
   * Something small beside the title, such as the Import page's chip about Fennl's button. A page
   * that sometimes has one passes null otherwise, so the title sits the same either way.
   */
  aside?: ReactNode;
}

/** Page title block. The heading takes focus after navigation (see AppShell). */
export function PageHeader({ title, note, children, aside }: PageHeaderProps) {
  return (
    <header className={styles.header}>
      {note ? <p className="hand-note">{note}</p> : null}
      {aside !== undefined ? (
        <div className={styles.titleRow}>
          <h1 tabIndex={-1} className={styles.title}>
            {title}
          </h1>
          {aside}
        </div>
      ) : (
        <h1 tabIndex={-1} className={styles.title}>
          {title}
        </h1>
      )}
      {children ? <div className={styles.intro}>{children}</div> : null}
    </header>
  );
}
