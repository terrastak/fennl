import { useEffect, useId, useState } from "react";
import {
  MAX_INVITES_AT_ONCE,
  type AdminInviteRequest,
  type AdminInviteRequests,
  type InviteCodeChoice,
  type InviteRequestStatus,
  type SendInvitesResult,
} from "../../shared/inviteRequests";
import { AdminIcon } from "./AdminIcon";
import styles from "./admin.module.css";

// Join the beta (U57, owner's choices 2026-12-10): people who asked for an invite on the front
// page. Taking requests on or off; the list by where each stands; Send invites emails the ticked
// ones a code and a link to sign up with it. Mark invited (a code sent another way) and Remove
// (someone who asks to be taken off) as before. The server records each change in the audit log
// first, by the requests' ids only.

type Filter = InviteRequestStatus | "all";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "waiting", label: "Waiting" },
  { id: "invited", label: "Invited" },
  { id: "joined", label: "Joined" },
  { id: "unconfirmed", label: "Not confirmed" },
  { id: "all", label: "All" },
];

/** Who can be sent an invite: confirmed, no account yet. */
const canInvite = (row: AdminInviteRequest) => row.status === "waiting" || row.status === "invited";

type Loaded = readonly [AdminInviteRequests | null, InviteCodeChoice[]];

/** The list and the codes that can go in an invite. */
async function fetchAll(): Promise<Loaded> {
  try {
    return await Promise.all([
      fetch("/api/admin/invite-requests").then((res) =>
        res.ok ? (res.json() as Promise<AdminInviteRequests>) : null,
      ),
      fetch("/api/admin/invite-requests/codes").then((res) =>
        res.ok ? (res.json() as Promise<InviteCodeChoice[]>) : [],
      ),
    ]);
  } catch {
    return [null, []];
  }
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function sendError(body: unknown): string {
  const error = (body as { error?: string; left?: number } | null)?.error;
  if (error === "not_enough_uses") {
    const left = (body as { left?: number }).left ?? 0;
    return `That code has ${left === 1 ? "1 use" : `${left} uses`} left. Pick fewer people or another code.`;
  }
  if (error === "code_not_usable") return "That code can't be used to sign up any more.";
  if (error === "nobody_to_invite") return "None of those can be sent an invite.";
  return "That didn't go through. Try again.";
}

function StatusTag({ row }: { row: AdminInviteRequest }) {
  if (row.status === "joined") {
    return (
      <span className={`${styles.tag} ${styles.tagFine}`}>
        <AdminIcon name="check" />
        Joined
      </span>
    );
  }
  if (row.status === "invited" && row.invitedAt) {
    return (
      <span className={`${styles.tag} ${styles.tagKnow}`}>
        Invited {day(row.invitedAt)}
        {row.inviteCode ? ` · ${row.inviteCode}` : ""}
      </span>
    );
  }
  if (row.status === "unconfirmed") return <span className={styles.tag}>Not confirmed</span>;
  return <span className={styles.tag}>Waiting</span>;
}

export function JoinBetaSection({ laptop = false }: { laptop?: boolean }) {
  const id = useId();
  const [data, setData] = useState<AdminInviteRequests | null>(null);
  const [codes, setCodes] = useState<InviteCodeChoice[]>([]);
  const [codeId, setCodeId] = useState("");
  const [filter, setFilter] = useState<Filter>("waiting");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const show = ([list, choices]: Loaded) => {
    if (!list) {
      setError("Couldn't load the invite requests.");
      return;
    }
    setData(list);
    setCodes(choices);
    setCodeId((current) =>
      choices.some((code) => code.id === current) ? current : (choices[0]?.id ?? ""),
    );
  };
  const load = async () => show(await fetchAll());

  useEffect(() => {
    let cancelled = false;
    void fetchAll().then((loaded) => {
      if (!cancelled) show(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = data?.requests ?? [];
  const counts: Record<Filter, number> = {
    waiting: 0,
    invited: 0,
    joined: 0,
    unconfirmed: 0,
    all: rows.length,
  };
  for (const row of rows) counts[row.status] += 1;
  const shown = filter === "all" ? rows : rows.filter((row) => row.status === filter);
  const pickable = shown.filter(canInvite);
  const pickedShown = pickable.filter((row) => picked.has(row.id));

  const toggle = (rowId: string) =>
    setPicked((before) => {
      const next = new Set(before);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });

  const pickAll = (on: boolean) =>
    setPicked(new Set(on ? pickable.slice(0, MAX_INVITES_AT_ONCE).map((row) => row.id) : []));

  const flipOpen = async () => {
    if (!data || busy) return;
    setBusy("open");
    setError(null);
    const res = await fetch("/api/admin/invite-requests/open", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ open: !data.open }),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      setError("That didn't go through. Try again.");
      return;
    }
    const { open } = (await res.json()) as { open: boolean };
    setData((before) => (before ? { ...before, open } : before));
  };

  const sendInvites = async () => {
    if (busy || pickedShown.length === 0 || !codeId) return;
    setBusy("send");
    setError(null);
    setSaid(null);
    const res = await fetch("/api/admin/invite-requests/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: pickedShown.map((row) => row.id), codeId }),
    }).catch(() => null);
    const body = res ? await res.json().catch(() => null) : null;
    setBusy(null);
    if (!res?.ok) {
      setError(sendError(body));
      return;
    }
    const { sent, failed } = body as SendInvitesResult;
    setPicked(new Set());
    setSaid(
      `Sent ${sent === 1 ? "1 invite" : `${sent} invites`}.` +
        (failed.length > 0
          ? ` ${failed.length === 1 ? "1 email" : `${failed.length} emails`} didn't go: try them again.`
          : ""),
    );
    await load();
  };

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
    setData((before) =>
      before
        ? {
            ...before,
            requests: before.requests.map((r) => (r.id === changed.id ? changed : r)),
          }
        : before,
    );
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
    setData((before) =>
      before ? { ...before, requests: before.requests.filter((r) => r.id !== row.id) } : before,
    );
  };

  const title = "Join the beta";
  const lede = "People who asked for an invite on the front page.";

  const openSwitch = data ? (
    laptop ? (
      <div className={`${styles.setBox} ${styles.block}`}>
        <div className={styles.setRow}>
          <div className={styles.setText}>
            <label htmlFor={`${id}-open`} className={styles.setName}>
              Taking requests
            </label>
            <p id={`${id}-open-help`} className={styles.setHelp} role="status">
              {data.open
                ? "Anyone can ask on the front page. Each address is confirmed by email first."
                : "Closed: the front page says it isn't taking requests right now."}
            </p>
          </div>
          {/* The knob moves and the word says it, so it isn't shown by colour alone. */}
          <span className={styles.switch}>
            <span aria-hidden="true">{data.open ? "On" : "Off"}</span>
            <input
              id={`${id}-open`}
              type="checkbox"
              role="switch"
              className={styles.switchInput}
              checked={data.open}
              aria-disabled={busy === "open" || undefined}
              aria-describedby={`${id}-open-help`}
              onChange={() => void flipOpen()}
            />
            <span className={styles.track} aria-hidden="true" />
          </span>
        </div>
      </div>
    ) : (
      <div className={styles.block}>
        <p className={styles.muted} role="status">
          {data.open
            ? "Taking requests: anyone can ask on the front page."
            : "Closed: the front page isn't taking requests."}
        </p>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => void flipOpen()}
          disabled={busy === "open"}
        >
          {data.open ? "Stop taking requests" : "Take requests again"}
        </button>
      </div>
    )
  ) : null;

  const filters = (
    <div className={styles.period} role="group" aria-label="Show">
      {FILTERS.map((f) => (
        <button
          key={f.id}
          type="button"
          className={styles.seg}
          aria-pressed={filter === f.id}
          onClick={() => {
            setFilter(f.id);
            setPicked(new Set());
          }}
        >
          {f.label} ({counts[f.id]})
        </button>
      ))}
    </div>
  );

  // Send invites: the code, then the one ink button. Shown while there's anyone to pick, so the
  // table doesn't move as rows are ticked.
  const sendBar =
    pickable.length > 0 ? (
      <div className={styles.sendBar}>
        {codes.length === 0 ? (
          <p className={styles.muted}>
            No code can be sent. Make one that allows sign-up in Codes and sign-up.
          </p>
        ) : (
          <>
            <label className={styles.periodPick} htmlFor={`${id}-code`}>
              Code
              <select id={`${id}-code`} value={codeId} onChange={(e) => setCodeId(e.target.value)}>
                {codes.map((code) => (
                  <option key={code.id} value={code.id}>
                    {code.code} · {code.label}
                    {code.left === null ? "" : ` (${code.left} left)`}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={styles.button}
              disabled={pickedShown.length === 0 || busy === "send"}
              onClick={() => void sendInvites()}
            >
              {pickedShown.length === 0
                ? "Send invites"
                : `Send ${pickedShown.length === 1 ? "1 invite" : `${pickedShown.length} invites`}`}
            </button>
          </>
        )}
      </div>
    ) : null;

  const table =
    shown.length === 0 ? (
      <p className={laptop ? styles.boxNote : styles.muted}>
        {rows.length === 0
          ? "Nobody has asked yet. Addresses confirmed on the front page's Join the beta show here."
          : "None here."}
      </p>
    ) : (
      <div className={laptop ? `${styles.tableWrap} ${styles.tableBox}` : styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">
                {pickable.length > 0 ? (
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={pickedShown.length > 0 && pickedShown.length === pickable.length}
                    onChange={(e) => pickAll(e.target.checked)}
                  />
                ) : (
                  <span className="visually-hidden">Select</span>
                )}
              </th>
              <th scope="col">Email</th>
              <th scope="col">Asked</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.id}>
                <td>
                  {canInvite(row) ? (
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.email}`}
                      checked={picked.has(row.id)}
                      onChange={() => toggle(row.id)}
                    />
                  ) : null}
                </td>
                <td>{row.email}</td>
                <td>{day(row.createdAt)}</td>
                <td>
                  <StatusTag row={row} />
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
                      {row.status === "waiting" || row.status === "invited" ? (
                        <>
                          <button
                            type="button"
                            className={styles.linkButton}
                            disabled={busy === row.id}
                            onClick={() => void mark(row, row.status === "waiting")}
                          >
                            {row.status === "invited" ? "Not invited" : "Mark invited"}
                          </button>{" "}
                        </>
                      ) : null}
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
    );

  const body =
    data === null ? (
      error ? null : (
        <p role="status" className={laptop ? styles.boxNote : undefined}>
          Loading…
        </p>
      )
    ) : (
      <>
        {openSwitch}
        {filters}
        {sendBar}
        {table}
      </>
    );

  const lines = (
    <>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {said ? (
        <p role="status" className={styles.notice}>
          {said}
        </p>
      ) : null}
    </>
  );

  if (laptop) {
    return (
      <section className={styles.page} aria-labelledby={`${id}-title`}>
        <header className={styles.pageHead}>
          <h2 id={`${id}-title`} className={styles.pageTitle}>
            {title}
          </h2>
          <p className={styles.pageLede}>{lede}</p>
        </header>
        {lines}
        {body}
      </section>
    );
  }
  return (
    <section className={styles.card} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <p className={styles.muted}>{lede}</p>
      {lines}
      {body}
    </section>
  );
}
