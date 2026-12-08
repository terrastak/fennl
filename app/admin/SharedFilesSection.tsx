import { useEffect, useId, useState } from "react";
import { SHARED_FILE_REASON_WORDS, type SharedFileView } from "../../shared/sharedFiles";
import { AdminIcon } from "./AdminIcon";
import { adminRequest } from "./api";
import styles from "./admin.module.css";

// Admin console › Records › Shared files (U55 part 1, owner's choices 2026-12-08): files people sent
// with Send it because Fennl couldn't read them. Download (recorded in the log), Added to Fennl
// (emails the person that Fennl reads files like it now) and Delete, both asking first. Kept until
// deleted here; someone who wants theirs back asks through Send feedback.

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { dateStyle: "medium" });

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const what = (file: SharedFileView) =>
  [SHARED_FILE_REASON_WORDS[file.reason], file.appName ? `made with ${file.appName}` : ""]
    .filter(Boolean)
    .join(" · ");

type Asking = { id: string; action: "added" | "delete" } | null;

function Actions({
  file,
  laptop,
  asking,
  busy,
  onAsk,
  onDo,
}: {
  file: SharedFileView;
  laptop: boolean;
  asking: Asking;
  busy: boolean;
  onAsk: (asking: Asking) => void;
  onDo: (action: "added" | "delete") => void;
}) {
  const quiet = laptop ? styles.quiet : styles.linkButton;
  if (asking?.id === file.id) {
    const question =
      asking.action === "added"
        ? `Email ${file.name || file.email || "them"} that Fennl reads files like this now?`
        : "Delete this file for good?";
    return (
      <div className={styles.gapStatus} role="group" aria-label={`${question} ${file.fileName}`}>
        <span>{question}</span>
        <button type="button" className={quiet} disabled={busy} onClick={() => onDo(asking.action)}>
          {asking.action === "added" ? "Send email" : "Delete"}
        </button>
        <button type="button" className={styles.linkButton} onClick={() => onAsk(null)}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div className={styles.gapStatus}>
      <a
        className={quiet}
        href={`/api/admin/shared-files/${file.id}/download`}
        aria-label={`Download ${file.fileName}`}
      >
        Download
      </a>
      {file.addedAt ? (
        <span className={`${styles.tag} ${styles.tagFine}`}>
          <AdminIcon name="check" />
          Added {day(file.addedAt)}
        </span>
      ) : (
        <button
          type="button"
          className={quiet}
          aria-label={`Added to Fennl: ${file.fileName}`}
          onClick={() => onAsk({ id: file.id, action: "added" })}
        >
          Added to Fennl
        </button>
      )}
      <button
        type="button"
        className={quiet}
        aria-label={`Delete ${file.fileName}`}
        onClick={() => onAsk({ id: file.id, action: "delete" })}
      >
        Delete
      </button>
    </div>
  );
}

export function SharedFilesSection({
  laptop = false,
  onOpenAccount,
}: {
  laptop?: boolean;
  onOpenAccount: (userId: string) => void;
}) {
  const id = useId();
  // null while loading; "failed" when the list didn't load.
  const [files, setFiles] = useState<SharedFileView[] | "failed" | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState("");

  useEffect(() => {
    let cancelled = false;
    void adminRequest<{ files: SharedFileView[] }>("/api/admin/shared-files").then((result) => {
      if (cancelled) return;
      setFiles(result.ok ? (result.body as { files: SharedFileView[] }).files : "failed");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const act = async (file: SharedFileView, action: "added" | "delete") => {
    setBusy(true);
    setError(null);
    const result = await adminRequest<{ addedAt: number; emailed: boolean }>(
      action === "added"
        ? `/api/admin/shared-files/${file.id}/added`
        : `/api/admin/shared-files/${file.id}`,
      { method: action === "added" ? "POST" : "DELETE" },
    );
    setBusy(false);
    setAsking(null);
    if (!result.ok) {
      setError("That didn’t work. Try again.");
      return;
    }
    if (action === "delete") {
      setFiles((list) => (Array.isArray(list) ? list.filter((f) => f.id !== file.id) : list));
      setSaid(`Deleted ${file.fileName}`);
      return;
    }
    const body = result.body as { addedAt: number; emailed: boolean };
    setFiles((list) =>
      Array.isArray(list)
        ? list.map((f) => (f.id === file.id ? { ...f, addedAt: body.addedAt } : f))
        : list,
    );
    if (body.emailed) setSaid(`Marked added and emailed: ${file.fileName}`);
    else setError("Marked added, but the email couldn’t be sent.");
  };

  const person = (file: SharedFileView) =>
    file.email ? (
      <button
        type="button"
        className={styles.linkButton}
        onClick={() => onOpenAccount(file.userId)}
      >
        {file.name || file.email}
      </button>
    ) : (
      <span className={styles.muted}>Account removed</span>
    );

  const actions = (file: SharedFileView) => (
    <Actions
      file={file}
      laptop={laptop}
      asking={asking}
      busy={busy}
      onAsk={setAsking}
      onDo={(action) => void act(file, action)}
    />
  );

  const title = "Shared files";
  const lede =
    "Files people sent because Fennl couldn’t read them. Kept until you delete them. Added to Fennl emails the person.";
  const errorLine =
    files === "failed" || error ? (
      <p role="alert" className={styles.error}>
        {files === "failed" ? "That didn’t load. Try again." : error}
      </p>
    ) : null;
  const saidLine = (
    <p role="status" className="visually-hidden">
      {said}
    </p>
  );

  const body =
    files === null ? (
      <p role="status" className={laptop ? styles.boxNote : undefined}>
        Loading…
      </p>
    ) : files === "failed" ? null : files.length === 0 ? (
      <p className={laptop ? styles.boxNote : styles.muted}>Nothing yet.</p>
    ) : laptop ? (
      <div className={`${styles.tableWrap} ${styles.tableBox}`}>
        <table className={`${styles.table} ${styles.sharedTable}`}>
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col">From</th>
              <th scope="col">Sent</th>
              <th scope="col" className={styles.figure}>
                Size
              </th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {files.map((file) => (
              <tr key={file.id} data-shared-file={file.id}>
                <td>
                  <span className={styles.gapWording}>{file.fileName}</span>
                  <span className={styles.gapOthers}>{what(file)}</span>
                </td>
                <td>{person(file)}</td>
                <td>{day(file.createdAt)}</td>
                <td className={styles.figure}>{size(file.bytes)}</td>
                <td>{actions(file)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <ul className={styles.gapList}>
        {files.map((file) => (
          <li key={file.id} data-shared-file={file.id}>
            <span className={styles.gapWording}>{file.fileName}</span>
            <span className={styles.gapFacts}>
              {[what(file), day(file.createdAt), size(file.bytes)].join(" · ")}
            </span>
            <span className={styles.gapFacts}>From {person(file)}</span>
            {actions(file)}
          </li>
        ))}
      </ul>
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
        {errorLine}
        {body}
        {saidLine}
      </section>
    );
  }
  return (
    <section className={styles.card} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <p className={styles.muted}>{lede}</p>
      {errorLine}
      {body}
      {saidLine}
    </section>
  );
}
