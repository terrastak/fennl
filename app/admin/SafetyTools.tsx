import { useEffect, useId, useState, type FormEvent } from "react";
import type { AccountDetail, AdminPhoto } from "../../shared/adminAccounts";
import type { RecipePhoto } from "../../shared/recipe";
import { formatBytes } from "../pages/plan";
import { setPhotoSource } from "../photos/cache";
import { PhotoViewer } from "../photos/PhotoViewer";
import { firstName } from "./accountView";
import { Cancel, Message, PasskeyMark } from "./AccountTools";
import { detailFrom, reloadDetail } from "./accountDetail";
import { adminRequest, errorOf } from "./api";
import styles from "./admin.module.css";

// The account page's safety tools (H2 part 3, owner's choices 2026-12-10, `spec.md` H2): suspend
// an account (or lift it), delete it on the person's request (the same 7-day wait they get), and
// look at its photos full size, removing one that breaks the terms. Each asks for a reason, kept
// in the admin log, and all but looking ask for the passkey again.

type OnChange = (next: AccountDetail | null) => Promise<void>;

const ERRORS: Record<string, string> = {
  reason_required: "Say why, in a few words: it’s kept in the admin log.",
  passkey_reconfirm: "Your passkey is needed again. Try once more.",
  target_is_admin: "Admin accounts can’t be suspended or deleted here.",
  message_too_long: "The message to them is too long: at most 1,000 characters.",
  family_starter:
    "They started a family. It has to be handed to someone else or ended first: View as them to do it.",
};

function longDay(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" });
}

function Reason({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={`${id}-reason`}>Reason (kept in the admin log)</label>
      <textarea
        id={`${id}-reason`}
        rows={2}
        minLength={5}
        maxLength={500}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** Suspend account, or Lift the suspension when it's suspended. */
export function SuspendTools({ detail, onChange }: { detail: AccountDetail; onChange: OnChange }) {
  const id = useId();
  const first = firstName(detail.name) || "They";
  const [message, setMessage] = useState("");
  // Ticked to start with (owner's choice 2026-12-10): a suspension is most likely for illegal
  // content, and Fennl shouldn't hand it back.
  const [illegal, setIllegal] = useState(true);
  const [email, setEmail] = useState(true);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const send = async (event: FormEvent, path: "suspend" | "unsuspend") => {
    event.preventDefault();
    setBusy(true);
    setDone(null);
    setError(null);
    const result = await adminRequest<AccountDetail>(
      `/api/admin/accounts/${encodeURIComponent(detail.id)}/${path}`,
      { body: path === "suspend" ? { reason, message, illegal, email } : { reason } },
    );
    setBusy(false);
    if (!result.ok) {
      setError(ERRORS[errorOf(result) ?? ""] ?? "That didn’t work. Try again.");
      return;
    }
    setReason("");
    setDone(
      path === "suspend"
        ? `Suspended.${email ? " An email tells them." : ""} It’s in the admin log.`
        : "The suspension is lifted. It’s in the admin log.",
    );
    await onChange(detailFrom(result.body) ?? (await reloadDetail(detail.id)));
  };

  const suspension = detail.suspension;
  if (suspension) {
    return (
      <>
        <p>
          Suspended since {longDay(suspension.since)}.{" "}
          {suspension.blocksExport
            ? `${first} can’t download their recipes.`
            : `${first} can sign in only to download their recipes.`}
        </p>
        {suspension.message ? (
          <p className={styles.muted}>What they were told: “{suspension.message}”</p>
        ) : null}
        <Message message={done} error={error} />
        <form className={styles.stack} onSubmit={(e) => void send(e, "unsuspend")}>
          <Reason id={id} value={reason} onChange={setReason} />
          <div className={styles.row}>
            <button
              type="submit"
              className={styles.button}
              disabled={busy || reason.trim().length < 5}
            >
              Lift the suspension
              <PasskeyMark />
            </button>
            <Cancel />
          </div>
        </form>
      </>
    );
  }

  return (
    <>
      <p className={styles.muted}>
        Signs them out everywhere and disconnects their browser extensions. They can still sign in,
        but see only a page saying their account is suspended. Nothing is deleted.
      </p>
      <Message message={done} error={error} />
      <form className={styles.stack} onSubmit={(e) => void send(e, "suspend")}>
        <div className={styles.field}>
          <label htmlFor={`${id}-message`}>What to tell them (optional)</label>
          <textarea
            id={`${id}-message`}
            rows={3}
            maxLength={1000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            aria-describedby={`${id}-message-hint`}
          />
          <p id={`${id}-message-hint`} className={styles.hint}>
            Shown on their suspended page and in the email.
          </p>
        </div>
        <label className={styles.choice}>
          <input type="checkbox" checked={illegal} onChange={(e) => setIllegal(e.target.checked)} />
          Illegal content: they can’t download their recipes
        </label>
        <label className={styles.choice}>
          <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} />
          Email them
        </label>
        <Reason id={id} value={reason} onChange={setReason} />
        <div className={styles.row}>
          <button
            type="submit"
            className={styles.button}
            disabled={busy || reason.trim().length < 5}
          >
            Suspend account
            <PasskeyMark />
          </button>
          <Cancel />
        </div>
      </form>
    </>
  );
}

/** Delete account on the person's request: the same 7-day wait as their own Delete account. */
export function DeleteOnRequest({
  detail,
  onChange,
}: {
  detail: AccountDetail;
  onChange: OnChange;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (detail.deleteAfter) {
    return (
      <p>
        Waiting to be deleted on {longDay(detail.deleteAfter)}. If they sign in before then, the
        account is kept.
      </p>
    );
  }

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setDone(null);
    setError(null);
    const result = await adminRequest<AccountDetail>(
      `/api/admin/accounts/${encodeURIComponent(detail.id)}/delete`,
      { body: { reason } },
    );
    setBusy(false);
    if (!result.ok) {
      setError(ERRORS[errorOf(result) ?? ""] ?? "That didn’t work. Try again.");
      return;
    }
    setReason("");
    setDone("Signed out everywhere. An email tells them. It’s in the admin log.");
    await onChange(detailFrom(result.body) ?? (await reloadDetail(detail.id)));
  };

  return (
    <>
      <p className={styles.muted}>
        For someone who asked to have their account deleted. It’s deleted for good after 7 days, as
        when they do it themselves: they’re signed out everywhere and emailed, and signing in before
        then keeps the account.
      </p>
      <Message message={done} error={error} />
      <form className={styles.stack} onSubmit={(e) => void send(e)}>
        <Reason id={id} value={reason} onChange={setReason} />
        <div className={styles.row}>
          <button
            type="submit"
            className={styles.button}
            disabled={busy || reason.trim().length < 5}
          >
            Delete account
            <PasskeyMark />
          </button>
          <Cancel />
        </div>
      </form>
    </>
  );
}

/** A photo as the viewer takes it: only its hash and size matter here. */
function asRecipePhoto(photo: AdminPhoto, sortOrder: number): RecipePhoto {
  return {
    id: photo.hash,
    recipeId: "",
    imageHash: photo.hash,
    role: "photo",
    // A photo no recipe ever showed has no size kept: the viewer fits a square until it loads.
    width: photo.width || 1200,
    height: photo.height || 1200,
    sortOrder,
    addedByUserId: "",
    updatedAt: photo.createdAt,
    deletedAt: null,
    serverSeq: 0,
  };
}

/**
 * The account's photos, small, newest first; each opens full size in the photo viewer, to zoom
 * into (owner's choice 2026-12-10: a small copy is too hard to judge). Remove photo deletes it,
 * takes it off every recipe and stops anyone uploading it again.
 */
export function PhotoTools({ detail }: { detail: AccountDetail }) {
  const id = useId();
  const base = `/api/admin/accounts/${encodeURIComponent(detail.id)}/photos`;
  const [photos, setPhotos] = useState<AdminPhoto[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [removing, setRemoving] = useState<AdminPhoto | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The viewer fetches photos through the admin's own routes while this is open.
  useEffect(() => {
    setPhotoSource((hash, size) => `${base}/${hash}${size === "thumb" ? "/thumb" : ""}`);
    return () => setPhotoSource(null);
  }, [base]);

  useEffect(() => {
    let cancelled = false;
    void adminRequest<{ photos: AdminPhoto[] }>(base).then((result) => {
      if (cancelled) return;
      if (result.ok) setPhotos((result.body as { photos: AdminPhoto[] }).photos);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [base]);

  const remove = async (event: FormEvent) => {
    event.preventDefault();
    if (!removing) return;
    setBusy(true);
    setDone(null);
    setError(null);
    const result = await adminRequest<{ recipes: number }>(`${base}/${removing.hash}/remove`, {
      body: { reason },
    });
    setBusy(false);
    if (!result.ok) {
      setError(ERRORS[errorOf(result) ?? ""] ?? "That didn’t work. Try again.");
      return;
    }
    const recipes = (result.body as { recipes: number }).recipes;
    setPhotos((list) => (list ?? []).filter((p) => p.hash !== removing.hash));
    setRemoving(null);
    setReason("");
    setDone(
      `Removed${recipes > 0 ? ` from ${recipes} recipe${recipes === 1 ? "" : "s"}` : ""}. Nobody can upload it again. It’s in the admin log.`,
    );
  };

  if (failed) {
    return (
      <p role="alert" className={styles.error}>
        Couldn’t load the photos. Try again.
      </p>
    );
  }
  if (!photos) return <p role="status">Loading…</p>;

  const shown = photos.map(asRecipePhoto);
  return (
    <>
      <p className={styles.muted}>
        {photos.length === 0
          ? "No photos."
          : `${photos.length} photo${photos.length === 1 ? "" : "s"}, newest first. Opening this is in the admin log.`}
      </p>
      <Message message={done} error={null} />
      {removing ? (
        <form className={styles.stack} onSubmit={(e) => void remove(e)}>
          <div className={styles.removing}>
            <img src={`${base}/${removing.hash}/thumb`} alt="The photo to remove" />
            <p>
              Deleted, taken off{" "}
              {removing.recipes === 1 ? "the recipe" : `the ${removing.recipes} recipes`} showing
              it, and nobody can upload it again.
            </p>
          </div>
          <Message message={null} error={error} />
          <Reason id={id} value={reason} onChange={setReason} />
          <div className={styles.row}>
            <button
              type="submit"
              className={styles.button}
              disabled={busy || reason.trim().length < 5}
            >
              Remove photo
              <PasskeyMark />
            </button>
            <button type="button" className={styles.secondary} onClick={() => setRemoving(null)}>
              Keep it
            </button>
          </div>
        </form>
      ) : null}
      {photos.length > 0 ? (
        <ul className={styles.photoGrid} aria-label="Their photos">
          {photos.map((photo, i) => (
            <li key={photo.hash}>
              <button
                type="button"
                className={styles.photoButton}
                onClick={() => setOpen(i)}
                aria-label={`Open photo ${i + 1}, added ${longDay(photo.createdAt)}`}
              >
                <img src={`${base}/${photo.hash}/thumb`} alt="" loading="lazy" />
              </button>
              <span className={styles.hint}>
                {new Date(photo.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })} ·{" "}
                {formatBytes(photo.bytes)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {open !== null && shown[open] ? (
        <PhotoViewer
          photos={shown}
          index={open}
          title={detail.name || detail.email}
          addedBy={() => null}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
          actions={
            <button
              type="button"
              data-danger=""
              onClick={() => {
                const photo = photos[open];
                setOpen(null);
                setError(null);
                setRemoving(photo ?? null);
              }}
            >
              Remove photo…
            </button>
          }
        />
      ) : null}
    </>
  );
}
