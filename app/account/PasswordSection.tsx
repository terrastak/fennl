import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { PASSWORD_LENGTH, type PasswordStatus } from "../../shared/password";
import { RESET_PASSWORD_PATH, authClient, useSession } from "../auth/client";
import { deviceId } from "../devices/deviceId";
import { reconnectExtension } from "../extension/useExtension";
import { CHECK, PEN, RowIcon } from "../pages/SettingsRow";
import settings from "../pages/SettingsPage.module.css";
import pages from "../pages/pages.module.css";
import { usePointer } from "../recipes/usePointer";
import { ACCOUNT_ICONS } from "./accountIcons";
import styles from "./password.module.css";

// Settings › Account › Password (U72, owner's choices 2026-12-23): when it was last changed, and
// "Change password…", which opens its box in place as "Change email…" does. The current password,
// the new one and Confirm password; each problem is said beside its own box, and whether the two
// new ones match is said as they're typed. "Forgot it?" sends the link to choose a new one.

type Place = "current" | "next" | "confirm" | "form";
interface Problem {
  at: Place;
  text: string;
}

const MISMATCH = "The new passwords don’t match.";

const TOO_SHORT: Problem = {
  at: "next",
  text: `Use at least ${PASSWORD_LENGTH.min} characters.`,
};

const PROBLEMS: Record<string, Problem> = {
  INVALID_PASSWORD: { at: "current", text: "That isn’t your current password." },
  TOO_MANY_WRONG_PASSWORDS: {
    at: "current",
    text: "Too many wrong passwords. Wait 15 minutes, or use Forgot it?",
  },
  SAME_PASSWORD: { at: "next", text: "That’s the password you have now." },
  PASSWORD_TOO_SHORT: TOO_SHORT,
  PASSWORD_TOO_LONG: { at: "next", text: `Use ${PASSWORD_LENGTH.max} characters or fewer.` },
  not_while_impersonating: { at: "form", text: "Support changes this from the admin console." },
};
const FAILED: Problem = { at: "form", text: "That didn’t work. Please try again." };

const NAMES: Record<string, string> = { google: "Google", apple: "Apple" };

/** "Last changed Oct 3, 2026", and the other ways the account signs in, if any. */
function statusText({ changedAt, others }: PasswordStatus): string {
  const names = others.map((id) => NAMES[id] ?? id).join(" and ");
  if (!changedAt) return names ? `None. You sign in with ${names}.` : "None.";
  const date = new Date(changedAt).toLocaleDateString(undefined, { dateStyle: "medium" });
  return `Last changed ${date}${names ? `. You can also sign in with ${names}.` : ""}`;
}

export function PasswordSection() {
  const laptop = usePointer();
  const email = useSession().data?.user.email ?? "";
  const [status, setStatus] = useState<PasswordStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<"form" | "link" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const boxId = useId();
  const titleId = useId();

  const load = useCallback(
    () =>
      fetch("/api/account/password")
        .then((res) => (res.ok ? (res.json() as Promise<PasswordStatus>) : Promise.reject()))
        .then(setStatus, () => setFailed(true)),
    [],
  );
  useEffect(() => void load(), [load]);

  const close = () => {
    setOpen(null);
    // After the box is gone, so the button is where it was.
    requestAnimationFrame(() => opener.current?.focus());
  };

  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || busy) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };

  const changed = (othersSignedOut: boolean) => {
    setDone(
      othersSignedOut
        ? "Password changed. Your other devices are signed out."
        : "Password changed.",
    );
    close();
    void load();
    // Its key stopped with the old password: connected again here, so nothing is lost.
    void reconnectExtension(email);
  };

  const button = (
    <button
      ref={opener}
      type="button"
      className={laptop ? settings.rowButton : styles.button}
      aria-expanded={open !== null}
      aria-controls={open ? boxId : undefined}
      onClick={() => {
        if (open) return close();
        setDone(null);
        setOpen("form");
      }}
    >
      {laptop ? <RowIcon path={PEN} /> : null}
      Change password…
    </button>
  );

  // One line, there from the start, so nothing under it moves as it loads (U29).
  const line =
    done && !open ? (
      <p role="status" className={styles.done}>
        <RowIcon path={CHECK} className={styles.icon} />
        {done}
      </p>
    ) : failed ? (
      <p role="alert" className={styles.line}>
        Couldn&rsquo;t load this just now.
      </p>
    ) : (
      <p className={styles.line}>{status ? statusText(status) : "\u00a0"}</p>
    );

  // An account that signs in only with Google or Apple has none to change (setting one: U73).
  const hasPassword = status === null || status.changedAt !== null;

  const box = open ? (
    <div id={boxId} className={styles.box} onKeyDown={escape}>
      {open === "form" ? (
        <PasswordForm
          email={email}
          laptop={laptop}
          busy={busy}
          setBusy={setBusy}
          onChanged={changed}
          onLinkSent={() => setOpen("link")}
          onCancel={close}
        />
      ) : (
        <LinkSent email={email} laptop={laptop} onClose={close} />
      )}
    </div>
  ) : null;

  if (laptop) {
    return (
      <section aria-label="Password" className={styles.section}>
        <div className={settings.row}>
          <div className={settings.rowText}>
            <p className={settings.rowName}>Password</p>
            {line}
          </div>
          {hasPassword ? <div className={settings.rowControl}>{button}</div> : null}
        </div>
        {box}
      </section>
    );
  }
  return (
    <section
      aria-labelledby={titleId}
      className={`${pages.card} ${pages.stacked} ${styles.section}`}
    >
      <h2 id={titleId} className={styles.title}>
        Password
      </h2>
      {line}
      {/* While the box is open, its own Cancel closes it. */}
      {hasPassword && !open ? button : null}
      {box}
    </section>
  );
}

function PasswordForm({
  email,
  laptop,
  busy,
  setBusy,
  onChanged,
  onLinkSent,
  onCancel,
}: {
  email: string;
  laptop: boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onChanged: (othersSignedOut: boolean) => void;
  onLinkSent: () => void;
  onCancel: () => void;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [leftConfirm, setLeftConfirm] = useState(false);
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [problem, setProblem] = useState<Problem | null>(null);
  const currentBox = useRef<HTMLInputElement>(null);
  const nextBox = useRef<HTMLInputElement>(null);
  const confirmBox = useRef<HTMLInputElement>(null);
  useEffect(() => currentBox.current?.focus(), []);

  const long = next.length >= PASSWORD_LENGTH.min;
  const same = confirm !== "" && confirm === next;
  // Said once they've left the box, or typed as much as in the first: never halfway through.
  const differs = confirm !== "" && !same && (leftConfirm || confirm.length >= next.length);
  const at = (place: Place) => (problem?.at === place ? problem.text : null);

  const stop = (what: Problem) => {
    setProblem(what);
    const box = { current: currentBox, next: nextBox, confirm: confirmBox, form: null }[what.at];
    box?.current?.focus();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!current) return stop({ at: "current", text: "Type the password you use now." });
    if (!long) return stop(TOO_SHORT);
    if (!confirm) return stop({ at: "confirm", text: "Confirm your new password." });
    if (!same) return stop({ at: "confirm", text: MISMATCH });
    setBusy(true);
    setProblem(null);
    const res = await fetch("/api/account/password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        currentPassword: current,
        newPassword: next,
        signOutOthers,
        deviceId: deviceId(),
      }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) return onChanged(signOutOthers);
    const code = ((await res?.json().catch(() => null)) as { error?: string } | null)?.error;
    stop(PROBLEMS[code ?? ""] ?? FAILED);
  };

  const forgot = async () => {
    setBusy(true);
    setProblem(null);
    const { error } = await authClient
      .requestPasswordReset({ email, redirectTo: RESET_PASSWORD_PATH })
      .catch(() => ({ error: { status: 0 } }));
    setBusy(false);
    if (!error) return onLinkSent();
    stop(
      error.status === 429
        ? { at: "form", text: "Too many tries. Please wait a few minutes, then try again." }
        : FAILED,
    );
  };

  return (
    <form
      className={styles.form}
      onSubmit={(event) => void submit(event)}
      aria-label="Change your password"
      noValidate
    >
      {/* So a password manager knows whose password this is. */}
      <input
        type="text"
        name="username"
        autoComplete="username"
        value={email}
        readOnly
        hidden
        aria-hidden="true"
      />
      <PasswordField
        ref={currentBox}
        label="Current password"
        name="current-password"
        autoComplete="current-password"
        value={current}
        onChange={(value) => {
          setCurrent(value);
          if (problem?.at === "current") setProblem(null);
        }}
        shown={showCurrent}
        onShow={() => setShowCurrent(!showCurrent)}
        showLabel="current password"
        problem={at("current")}
        aside={
          <button
            type="button"
            className={styles.forgot}
            disabled={busy}
            onClick={() => void forgot()}
          >
            Forgot it?
          </button>
        }
      />
      <PasswordField
        ref={nextBox}
        label="New password"
        name="new-password"
        autoComplete="new-password"
        value={next}
        onChange={(value) => {
          setNext(value);
          if (problem?.at === "next") setProblem(null);
        }}
        shown={showNew}
        onShow={() => setShowNew(!showNew)}
        showLabel="new passwords"
        problem={at("next")}
        note={`At least ${PASSWORD_LENGTH.min} characters`}
        good={long}
      />
      <PasswordField
        ref={confirmBox}
        label="Confirm password"
        name="confirm-password"
        autoComplete="new-password"
        value={confirm}
        onChange={(value) => {
          setConfirm(value);
          setLeftConfirm(false);
          if (problem?.at === "confirm") setProblem(null);
        }}
        onLeave={() => setLeftConfirm(true)}
        shown={showNew}
        problem={at("confirm") ?? (differs ? MISMATCH : null)}
        note={long && same ? "They match" : undefined}
        good
      />
      <label className={styles.others}>
        <input
          type="checkbox"
          checked={signOutOthers}
          onChange={(event) => setSignOutOthers(event.target.checked)}
        />
        <span>
          Sign out my other devices
          <span className={styles.othersNote}>They&rsquo;ll need the new password.</span>
        </span>
      </label>
      {at("form") ? (
        <p role="alert" className={styles.problem}>
          <RowIcon path={ACCOUNT_ICONS.alert} className={styles.icon} />
          {at("form")}
        </p>
      ) : null}
      <div className={styles.buttons}>
        <button type="submit" className={styles.save} disabled={busy}>
          {busy ? "Saving…" : "Change password"}
        </button>
        <button
          type="button"
          className={laptop ? styles.cancel : styles.button}
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function PasswordField({
  ref,
  label,
  name,
  autoComplete,
  value,
  onChange,
  onLeave,
  shown,
  onShow,
  showLabel,
  problem,
  note,
  good = false,
  aside,
}: {
  ref: React.Ref<HTMLInputElement>;
  label: string;
  name: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  onLeave?: () => void;
  shown: boolean;
  /** With a Show button; without one, the box above's button shows this too. */
  onShow?: () => void;
  showLabel?: string;
  problem: string | null;
  /** Said beside the box when there's no problem, with a green tick when `good`. */
  note?: string | undefined;
  good?: boolean;
  aside?: ReactNode;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor={id}>{label}</label>
        {aside}
      </div>
      <div className={styles.inputBox}>
        <input
          ref={ref}
          id={id}
          name={name}
          type={shown ? "text" : "password"}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={PASSWORD_LENGTH.max}
          required
          value={value}
          data-show={onShow ? "" : undefined}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onLeave}
          aria-invalid={problem ? true : undefined}
          aria-describedby={noteId}
        />
        {onShow ? (
          <button
            type="button"
            className={styles.show}
            aria-label={`${shown ? "Hide" : "Show"} ${showLabel}`}
            onClick={onShow}
          >
            {shown ? "Hide" : "Show"}
          </button>
        ) : null}
      </div>
      <div id={noteId} className={styles.note} aria-live="polite">
        {problem ? (
          <p className={styles.problem}>
            <RowIcon path={ACCOUNT_ICONS.alert} className={styles.icon} />
            {problem}
          </p>
        ) : note ? (
          <p className={good ? styles.good : undefined}>
            {good ? <RowIcon path={CHECK} className={styles.icon} /> : null}
            {note}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** "Forgot it?" pressed: the link is on its way. */
function LinkSent({
  email,
  laptop,
  onClose,
}: {
  email: string;
  laptop: boolean;
  onClose: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  return (
    <div className={styles.sent}>
      <RowIcon path={ACCOUNT_ICONS.mail} className={styles.sentIcon} />
      <div className={styles.sentWords}>
        <p role="status">
          We sent a link to <strong>{email}</strong>. Open it to choose a new password.
        </p>
        <p className={styles.line}>
          It works for 1 hour. Using it signs you out everywhere, this device too.
        </p>
      </div>
      <button
        ref={button}
        type="button"
        className={laptop ? settings.rowButton : styles.button}
        onClick={onClose}
      >
        Close
      </button>
    </div>
  );
}
