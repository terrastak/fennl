import { useEffect, useId, useRef, useState } from "react";
import {
  copyDay,
  type BackupComparison,
  type BackupCopy,
  type BackupList,
  type RestoreHow,
  type RestoreResult,
} from "../../shared/backups";
import type { AccountDetail } from "../../shared/adminAccounts";
import { firstName } from "./accountView";
import { adminRequest, errorOf } from "./api";
import { PasskeyMark } from "./AccountTools";
import { usePointer } from "../recipes/usePointer";
import styles from "./admin.module.css";

// Restore from a backup (H3, owner's choices 2026-12-09; mockups "Fennl: Backups"): the account's
// nightly copies, one compared with now, and the two ways to restore it, the admin choosing each
// time. Restoring asks first (with a reason for the log), then for the passkey.

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function titles(list: { title: string }[], max = 4): string {
  const names = list.slice(0, max).map((r) => r.title || "Untitled");
  return list.length > max ? `${names.join(", ")} and ${list.length - max} more` : names.join(", ");
}

const RESTORE_ERRORS: Record<string, string> = {
  reason_required: "Say why, in a few words: it’s kept in the admin log.",
  passkey_reconfirm: "Your passkey is needed again. Try once more.",
  not_found: "That copy isn’t there any more. Pick another.",
};

export function BackupRestore({ detail }: { detail: AccountDetail }) {
  const id = useId();
  const name = firstName(detail.name) || "This person";
  const base = `/api/admin/accounts/${encodeURIComponent(detail.id)}/backups`;
  const [now] = useState(() => Date.now());
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [copies, setCopies] = useState<BackupCopy[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [comparison, setComparison] = useState<BackupComparison | null>(null);
  const [how, setHow] = useState<RestoreHow>("missing");
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void adminRequest<BackupList>(base).then((result) => {
      const list = result.ok ? (result.body as BackupList).copies : [];
      setCopies(list);
      setPicked(list[0]?.id ?? null);
      if (!result.ok) setError("The copies couldn’t be loaded. Try again.");
    });
  }, [base]);

  // Compared again after a restore (`round`).
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!picked) return;
    let current = true;
    void adminRequest<BackupComparison>(`${base}/${encodeURIComponent(picked)}/compare`).then(
      (result) => {
        if (!current) return;
        if (result.ok) setComparison(result.body as BackupComparison);
        else setError("That copy couldn’t be read. Try another, or again in a moment.");
      },
    );
    return () => {
      current = false;
    };
  }, [base, picked, round]);

  if (copies === null) return <p className={styles.muted}>Loading the copies…</p>;
  const day = (copy: BackupCopy | undefined) => (copy ? copyDay(copy.takenAt, now, timeZone) : "");
  const chosen = copies.find((c) => c.id === picked);
  const daily = copies.filter((c) => !c.monthly);
  const monthly = copies.filter((c) => c.monthly);

  const intro = (
    <p className={styles.muted}>
      A copy of {name}’s recipes is kept each night they change: every night for 30 days, then one a
      month for a year. Photos aren’t in the copy; they’re kept separately.
    </p>
  );
  if (copies.length === 0) {
    return (
      <>
        {intro}
        <p>No copies yet. The first is made the night after {name} adds a recipe.</p>
        {error ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}
      </>
    );
  }

  const c = comparison;
  const differs = c
    ? c.deleted.length + c.changed.length + c.added.length + c.otherDifferences > 0
    : false;
  return (
    <>
      {intro}
      {done ? (
        <p role="status" className={styles.notice}>
          {done}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      <div className={styles.backupGrid}>
        <nav aria-labelledby={`${id}-copies`} className={styles.backupCopies}>
          <h3 id={`${id}-copies`} className={styles.backupHeading}>
            Copies
          </h3>
          <ul>
            {daily.map((copy) => (
              <CopyButton
                key={copy.id}
                label={day(copy)}
                on={copy.id === picked}
                onPick={() => {
                  setDone(null);
                  setComparison(null);
                  setPicked(copy.id);
                }}
              />
            ))}
          </ul>
          {monthly.length > 0 ? (
            <>
              <h4 className={styles.backupGroup}>Monthly</h4>
              <ul>
                {monthly.map((copy) => (
                  <CopyButton
                    key={copy.id}
                    label={day(copy)}
                    on={copy.id === picked}
                    onPick={() => {
                      setDone(null);
                      setComparison(null);
                      setPicked(copy.id);
                    }}
                  />
                ))}
              </ul>
            </>
          ) : null}
        </nav>
        <div className={styles.backupMain}>
          <h3 className={styles.backupHeading}>
            The copy from {chosen ? day(chosen).replace("Last night", "last night") : ""}, compared
            with now
          </h3>
          {/* Its room kept while the comparison loads, so nothing below jumps (U29). */}
          <div className={styles.backupCompare} aria-busy={!c}>
            {!c ? (
              <p className={styles.muted}>Comparing…</p>
            ) : !differs ? (
              <p>Nothing differs: the account is as it was then.</p>
            ) : (
              <ul className={styles.backupDiffs}>
                {c.deleted.length > 0 ? (
                  <li>
                    <strong>{plural(c.deleted.length, "recipe")} deleted since then:</strong>{" "}
                    {titles(c.deleted)}
                  </li>
                ) : null}
                {c.changed.length > 0 ? (
                  <li>{plural(c.changed.length, "recipe")} changed since then</li>
                ) : null}
                {c.added.length > 0 ? (
                  <li>{plural(c.added.length, "recipe")} added since then</li>
                ) : null}
                {c.otherDifferences > 0 ? (
                  <li>Categories, stars and notes: {plural(c.otherDifferences, "difference")}</li>
                ) : null}
              </ul>
            )}
            {c && c.deleted.length + c.changed.length + c.added.length > 0 ? (
              <details className={styles.backupDetails}>
                <summary>See every recipe that differs</summary>
                {(
                  [
                    ["Deleted since", c.deleted],
                    ["Changed since", c.changed],
                    ["Added since", c.added],
                  ] as const
                ).map(([heading, list]) =>
                  list.length > 0 ? (
                    <div key={heading}>
                      <h4 className={styles.backupGroup}>{heading}</h4>
                      <ul>
                        {list.map((r) => (
                          <li key={r.id}>{r.title || "Untitled"}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null,
                )}
              </details>
            ) : null}
          </div>
          {c && differs && chosen ? (
            <>
              <fieldset className={styles.choices}>
                <legend>How to restore</legend>
                <label className={styles.backupHow}>
                  <input
                    type="radio"
                    name={`${id}-how`}
                    checked={how === "missing"}
                    onChange={() => setHow("missing")}
                  />
                  <span>
                    <strong>Bring back only what’s missing</strong>
                    <span className={styles.backupHowText}>{missingWords(c)}</span>
                  </span>
                </label>
                <label className={styles.backupHow}>
                  <input
                    type="radio"
                    name={`${id}-how`}
                    checked={how === "replace"}
                    onChange={() => setHow("replace")}
                  />
                  <span>
                    <strong>Replace the account with the copy</strong>
                    <span className={styles.backupHowText}>{replaceWords(c, day(chosen))}</span>
                  </span>
                </label>
              </fieldset>
              <div className={styles.row}>
                <button type="button" className={styles.button} onClick={() => setAsking(true)}>
                  Restore…
                  <PasskeyMark />
                </button>
                <span className={styles.muted}>Goes in the admin log</span>
              </div>
            </>
          ) : null}
        </div>
      </div>
      {asking && c && chosen ? (
        <ConfirmRestore
          how={how}
          name={name}
          day={day(chosen)}
          comparison={c}
          onClose={() => setAsking(false)}
          onRestore={async (reason) => {
            const result = await adminRequest<RestoreResult>(
              `${base}/${encodeURIComponent(chosen.id)}/restore`,
              { body: { how, reason } },
            );
            if (!result.ok) {
              return RESTORE_ERRORS[errorOf(result) ?? ""] ?? "That didn’t restore. Try again.";
            }
            setAsking(false);
            setDone(doneWords(result.body as RestoreResult, name));
            setRound((n) => n + 1);
            return null;
          }}
        />
      ) : null}
    </>
  );
}

function CopyButton({ label, on, onPick }: { label: string; on: boolean; onPick: () => void }) {
  return (
    <li>
      <button type="button" className={styles.backupCopy} aria-pressed={on} onClick={onPick}>
        {label}
      </button>
    </li>
  );
}

function missingWords(c: BackupComparison): string {
  const parts: string[] = [];
  if (c.deleted.length > 0) {
    parts.push(
      c.deleted.length === 1
        ? "The deleted recipe comes back."
        : `The ${c.deleted.length} deleted recipes come back.`,
    );
  }
  if (c.changed.length > 0) {
    parts.push(
      `${c.changed.length === 1 ? "The changed one gets" : `The ${c.changed.length} changed ones get`} the copy’s version as a new version, so today’s stays in their History.`,
    );
  }
  if (c.added.length > 0) {
    parts.push(
      c.added.length === 1
        ? "The one added since stays."
        : `The ${c.added.length} added since stay.`,
    );
  }
  if (parts.length === 0) parts.push("Categories, stars and notes gone since then come back.");
  return parts.join(" ");
}

function replaceWords(c: BackupComparison, day: string): string {
  const when = day === "Last night" ? "last night" : day;
  const added =
    c.added.length === 0
      ? ""
      : c.added.length === 1
        ? " The recipe added since goes to Trash, where it stays 30 days."
        : ` The ${c.added.length} recipes added since go to Trash, where they stay 30 days.`;
  return `Everything goes back to ${when}.${added}`;
}

function doneWords(r: RestoreResult, name: string): string {
  const parts: string[] = [];
  if (r.broughtBack > 0) parts.push(`${plural(r.broughtBack, "recipe")} brought back`);
  if (r.changed > 0) parts.push(`${plural(r.changed, "recipe")} given the copy’s version`);
  if (r.toTrash > 0) parts.push(`${plural(r.toTrash, "recipe")} moved to Trash`);
  if (r.otherRecords > 0) parts.push(`${plural(r.otherRecords, "other record")} restored`);
  const gone =
    r.photosGone > 0
      ? ` ${plural(r.photosGone, "photo")} couldn’t come back: their files were already deleted.`
      : "";
  return `Restored: ${parts.join(", ") || "nothing needed changing"}. ${name}’s devices show it at their next sync. It’s in the admin log.${gone}`;
}

function ConfirmRestore({
  how,
  name,
  day,
  comparison: c,
  onClose,
  onRestore,
}: {
  how: RestoreHow;
  name: string;
  day: string;
  comparison: BackupComparison;
  onClose: () => void;
  onRestore: (reason: string) => Promise<string | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const laptop = usePointer();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  const when = day === "Last night" ? "last night’s copy" : `the copy from ${day}`;
  const back = day === "Last night" ? "last night" : day;
  const lines: string[] = [];
  if (c.deleted.length > 0) {
    lines.push(
      c.deleted.length === 1
        ? `${c.deleted[0]?.title || "The recipe"}, deleted since, comes back.`
        : `The ${c.deleted.length} recipes deleted since come back.`,
    );
  }
  if (c.changed.length > 0) {
    lines.push(
      `${c.changed.length === 1 ? "The recipe changed since goes" : `The ${c.changed.length} changed since go`} back to ${back}. Today’s ${c.changed.length === 1 ? "version stays in its" : "versions stay in their"} History.`,
    );
  }
  if (how === "replace") {
    if (c.added.length > 0) {
      lines.push(
        `${c.added.length === 1 ? "The one added since" : `The ${c.added.length} added since`}, ${titles(c.added)}, ${c.added.length === 1 ? "goes to Trash, where it stays" : "go to Trash, where they stay"} 30 days.`,
      );
    }
    if (c.otherDifferences > 0) lines.push("Categories, stars and notes go back to how they were.");
  } else {
    if (c.otherDifferences > 0) lines.push("Categories, stars and notes gone since come back.");
    if (c.added.length > 0) lines.push("Nothing added since is removed.");
  }
  lines.push(`${name}’s devices show the change at their next sync. Tell ${name} first.`);
  const action = how === "replace" ? "Replace with the copy" : "Bring back what’s missing";
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
    >
      <h2 id={`${id}-title`} className={styles.dialogTitle}>
        {how === "replace"
          ? `Replace ${name}’s recipes with ${when}?`
          : `Bring back what’s missing from ${when}?`}
      </h2>
      <ul className={styles.dialogList}>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className={styles.field}>
        <label htmlFor={`${id}-reason`}>Why (kept in the admin log)</label>
        <textarea
          id={`${id}-reason`}
          rows={2}
          minLength={5}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      {/* Kept from the start, so a problem showing moves nothing (U29). */}
      <p role="alert" className={styles.dialogProblem}>
        {problem}
      </p>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.button}
          disabled={busy || reason.trim().length < 5}
          onClick={() => {
            setBusy(true);
            setProblem("");
            void onRestore(reason.trim()).then((said) => {
              setBusy(false);
              if (said) setProblem(said);
            });
          }}
        >
          {action}
        </button>
        <button
          type="button"
          className={laptop ? styles.plain : styles.secondary}
          onClick={() => dialog.current?.close()}
        >
          Cancel
        </button>
      </div>
      <p className={styles.muted}>Your passkey is asked for next.</p>
    </dialog>
  );
}
