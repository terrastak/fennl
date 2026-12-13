import { useEffect, useRef, type ReactNode } from "react";
import { goBack } from "../navigation";
import { Link } from "../router";
import { PRIVACY_PATH, TERMS_PATH } from "../legal/legal";
import { Logo } from "../shell/Logo";
import styles from "./auth.module.css";

interface AuthLayoutProps {
  path: string;
  title: string;
  children: ReactNode;
  /** A reading page (the privacy policy and terms, H2): a wider card. */
  wide?: boolean;
}

/** The frame for sign-in and the other account screens: the logo and one centered card. */
export function AuthLayout({ path, title, children, wide }: AuthLayoutProps) {
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);

  useEffect(() => {
    document.title = `${title} · Fennl`;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    // Same as the main app: after switching screens, start at the new heading.
    const heading = mainRef.current?.querySelector<HTMLElement>("h1");
    (heading ?? mainRef.current)?.focus();
  }, [path, title]);

  return (
    <div className={styles.page}>
      <header className={styles.brand}>
        <Link href="/sign-in" className={styles.brandLink} aria-label="Fennl">
          <Logo />
        </Link>
      </header>
      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className={`${styles.main} ${wide ? styles.wide : ""}`}
      >
        {/* The privacy policy and terms: back to where they were opened from (Settings, sign-up,
            each other), or the recipes; a Home Screen app has no Back button of its own. */}
        {wide ? (
          <a
            href="/"
            className={styles.back}
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              goBack("/");
            }}
          >
            ← Back
          </a>
        ) : null}
        <div className={styles.card}>{children}</div>
      </main>
      {/* The privacy policy and terms (H2), under every account screen. */}
      <nav aria-label="Privacy and terms" className={styles.legal}>
        <Link href={PRIVACY_PATH}>Privacy</Link>
        <Link href={TERMS_PATH}>Terms</Link>
      </nav>
    </div>
  );
}

interface AuthHeaderProps {
  title: string;
  note?: string;
  children?: ReactNode;
}

/** Title block for an account screen, with an optional handwritten note above it. */
export function AuthHeader({ title, note, children }: AuthHeaderProps) {
  return (
    <div className={styles.header}>
      {note ? <p className="hand-note">{note}</p> : null}
      <h1 tabIndex={-1} className={styles.title}>
        {title}
      </h1>
      {children ? <div className={styles.lead}>{children}</div> : null}
    </div>
  );
}
