import { useEffect, useState } from "react";
import type { AdminInviteRequest } from "../../shared/inviteRequests";
import { AdminIcon } from "./AdminIcon";
import styles from "./admin.module.css";

// Invite requests (U57): addresses left on the front page's Join the beta by people without a
// code, newest first. Mark invited once a code has been sent (from the admin's own email app);
// Remove takes an address off for good, for someone who asks. The server records each change in
// the audit log first.

function day(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function InviteRequestsSection({ laptop = false }: { laptop?: boolean }) {
  const [rows, setRows] = useState<AdminInviteRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/invite-requests")
      .then((res) => (res.ok ? (res.json() as Promise<AdminInviteRequest[]>) : null))
      .then((list) => {
        if (cancelled) return;
        if (list) setRows(list);
        else setError("Couldn't load the invite requests.");
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load the invite requests.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const mark = async (row: AdminInviteRequest, invited: boolean) => {
    if (busy) return;
    setBusy(row.id);
    setError(null);
    const res = await fetch(`/api/admin/invite-requests/${row.id}/invited`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invited }),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      setError("That didn't go through. Try again.");
      return;
    }
    const changed = (await res.json()) as AdminInviteRequest;
    setRows((list) => list?.map((r) => (r.id === changed.id ? changed : r)) ?? null);
  };

  const remove = async (row: AdminInviteRequest) => {
    if (busy) return;
    setBusy(row.id);
    setError(null);
    const res = await fetch(`/api/admin/invite-requests/${row.id}`, { method: "DELETE" }).catch(
      () => null,
    );
    setBusy(null);
    setRemoving(null);
    if (!res?.ok) {
      setError("That didn't go through. Try again.");
      return;
    }
    setRows((list) => list?.filter((r) => r.id !== row.id) ?? null);
  };

  const Title = laptop ? "h3" : "h2";
  const waiting = rows?.filter((r) => !r.invitedAt).length ?? 0;
  return (
    <section
      className={laptop ? styles.block : styles.card}
      aria-labelledby="invite-requests-title"
    >
      <div className={laptop ? styles.blockHead : styles.headingRow}>
        <Title id="invite-requests-title" className={laptop ? styles.blockTitle : undefined}>
          Invite requests
        </Title>
      </div>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {rows === null ? (
        error ? null : (
          <p role="status" className={laptop ? styles.boxNote : undefined}>
            Loading…
          </p>
        )
      ) : rows.length === 0 ? (
        <p className={laptop ? styles.boxNote : styles.muted}>
          Nobody has asked yet. Addresses left on the front page's Join the beta show here.
        </p>
      ) : (
        <>
          <div className={laptop ? `${styles.tableWrap} ${styles.tableBox}` : styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Email</th>
                  <th scope="col">Asked</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} data-done={row.invitedAt ? "" : undefined}>
                    <td>{row.email}</td>
                    <td>{day(row.createdAt)}</td>
                    <td>
                      {row.invitedAt ? (
                        <span className={`${styles.tag} ${styles.tagFine}`}>
                          <AdminIcon name="check" />
                          Invited {day(row.invitedAt)}
                        </span>
                      ) : (
                        <span className={styles.tag}>Waiting</span>
                      )}
                    </td>
                    <td>
                      {removing === row.id ? (
                        <>
                          <button
                            type="button"
                            className={styles.linkButton}
                            disabled={busy === row.id}
                            onClick={() => void remove(row)}
                          >
                            Remove for good
                          </button>{" "}
                          <button
                            type="button"
                            className={styles.linkButton}
                            onClick={() => setRemoving(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className={styles.linkButton}
                            disabled={busy === row.id}
                            onClick={() => void mark(row, !row.invitedAt)}
                          >
                            {row.invitedAt ? "Not invited" : "Mark invited"}
                          </button>{" "}
                          <button
                            type="button"
                            className={styles.linkButton}
                            onClick={() => setRemoving(row.id)}
                          >
                            Remove
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={laptop ? `${styles.hint} ${styles.underBox}` : styles.muted}>
            {waiting === 1 ? "1 waiting" : `${waiting} waiting`}. Send a code from your own email,
            then mark it invited.
          </p>
        </>
      )}
    </section>
  );
}
