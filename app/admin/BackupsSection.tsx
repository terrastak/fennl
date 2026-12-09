import { useEffect, useId, useState } from "react";
import type { BackupStatus } from "../../shared/backups";
import { adminRequest } from "./api";
import styles from "./admin.module.css";

// Admin console › Records › Backups (H3): how last night's copies went, the latest monthly check,
// and how much the copies take. Restoring is on each account's page.

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function BackupsSection({ laptop = false }: { laptop?: boolean }) {
  const id = useId();
  const [status, setStatus] = useState<BackupStatus | "failed" | null>(null);

  useEffect(() => {
    let cancelled = false;
    void adminRequest<BackupStatus>("/api/admin/backups").then((result) => {
      if (!cancelled) setStatus(result.ok ? (result.body as BackupStatus) : "failed");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const title = "Backups";
  const lede =
    "A copy of each person’s recipes is kept each night they change: every night for 30 days, then one a month for a year. Restore one from the person’s account page.";
  let body;
  if (status === null) body = <p role="status">Loading…</p>;
  else if (status === "failed") {
    body = (
      <p role="alert" className={styles.error}>
        That didn’t load. Try again.
      </p>
    );
  } else {
    const night = status.lastNight;
    const check = status.lastCheck;
    body = (
      <dl className={styles.backupFacts}>
        <dt>Last night</dt>
        <dd>
          {night ? (
            <>
              {plural(night.copied, "account")} copied, {night.unchanged} unchanged
              {night.failed > 0 ? (
                <strong className={styles.backupBad}>, {night.failed} failed</strong>
              ) : null}
              {night.waiting > 0 ? `, ${night.waiting} still to do` : ""}. Started {when(night.at)}.
            </>
          ) : (
            "No copies made yet."
          )}
        </dd>
        <dt>Monthly check</dt>
        <dd>
          {check ? (
            <>
              {when(check.at)}: {plural(check.checked, "copy", "copies")} read back
              {check.problems.length === 0 ? ", all whole." : "."}
              {check.problems.length > 0 ? (
                <ul className={styles.backupBad}>
                  {check.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            "Runs on the 2nd of each month."
          )}
        </dd>
        <dt>Stored</dt>
        <dd>
          {plural(status.copies, "copy", "copies")} of {plural(status.accounts, "account")},{" "}
          {size(status.bytes)}
        </dd>
      </dl>
    );
  }

  if (laptop) {
    return (
      <section className={styles.page} aria-labelledby={`${id}-title`}>
        <header className={styles.pageHead}>
          <h2 id={`${id}-title`} className={styles.pageTitle}>
            {title}
          </h2>
          <p className={styles.pageLede}>{lede}</p>
        </header>
        {body}
      </section>
    );
  }
  return (
    <section className={styles.card} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <p className={styles.muted}>{lede}</p>
      {body}
    </section>
  );
}
