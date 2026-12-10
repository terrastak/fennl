import { useEffect, useId, useState, type FormEvent } from "react";
import {
  ACCOUNT_DELETION,
  type DeletionRefusal,
  type DeletionScheduled,
} from "../../shared/accountDeletion";
import { authClient } from "../auth/client";
import { rememberDeletion } from "../auth/deletionNotice";
import { navigate } from "../navigation";
import recipes from "../recipes/recipes.module.css";
import { Link } from "../router";
import settings from "../pages/SettingsPage.module.css";
import styles from "./deleteAccount.module.css";

// "Delete account" in Settings › Account (H2 part 2, owner's choices 2026-12-09, choices 12 and
// 13): what will go, Download your data first, then the password (or, for an account that signs
// in only with Google or Apple, signing in again). The account then waits 7 days; signing in
// before then keeps it. The box opens in place under its row (the person opened it).

const SIGNED_IN_AGAIN = "delete";

/** The account's ways of signing in: "credential" (a password), "google", "apple". */
function useProviders(): string[] | null {
  const [providers, setProviders] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    void authClient.listAccounts().then(({ data }) => {
      if (live && data) setProviders(data.map((a) => a.providerId));
    });
    return () => {
      live = false;
    };
  }, []);
  return providers;
}

const PROBLEMS: Record<DeletionRefusal | "rate_limited" | "failed", string> = {
  wrong_password: "That password isn't right.",
  sign_in_again: "For your safety, sign in again first.",
  family_starter: "You started your family. Hand it over or end it first, in Settings › Family.",
  not_while_impersonating: "An account can't be deleted while acting as someone.",
  rate_limited: "Too many tries. Please wait an hour and try again.",
  failed: "Your account couldn't be deleted just now. Please try again.",
};

export function DeleteAccount({ laptop }: { laptop: boolean }) {
  const providers = useProviders();
  const [open, setOpen] = useState(
    () => new URLSearchParams(location.search).get(SIGNED_IN_AGAIN) !== null,
  );
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<keyof typeof PROBLEMS | null>(null);
  const passwordId = useId();
  const hasPassword = providers?.includes("credential") ?? false;
  const social = providers?.find((p) => p === "google" || p === "apple") ?? null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    const res = await fetch("/api/account/delete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(hasPassword ? { password } : {}),
    }).catch(() => null);
    if (res?.ok) {
      const { deleteAfter } = (await res.json()) as DeletionScheduled;
      // The sign-in page says when (kept here: signing out sends the app there by itself).
      rememberDeletion(deleteAfter);
      // Signed out everywhere already; this browser forgets the sign-in too.
      await authClient.signOut().catch(() => undefined);
      navigate("/sign-in", { replace: true });
      return;
    }
    const error = res
      ? ((await res.json().catch(() => ({}))) as { error?: string }).error
      : undefined;
    setProblem(error && error in PROBLEMS ? (error as keyof typeof PROBLEMS) : "failed");
    setBusy(false);
  };

  const signInAgain = () => {
    if (!social) return;
    void authClient.signIn.social({
      provider: social as "google" | "apple",
      callbackURL: `/settings/account?${SIGNED_IN_AGAIN}`,
    });
  };

  const row = (
    <div className={laptop ? settings.row : styles.phoneRow}>
      <div className={laptop ? settings.rowText : undefined}>
        <p className={laptop ? settings.rowName : styles.name}>Delete account</p>
        <p className={settings.help}>
          Your recipes, photos and everything else in your account, {ACCOUNT_DELETION.days} days
          after you ask.
        </p>
      </div>
      {open ? null : (
        <div className={laptop ? settings.rowControl : undefined}>
          <button
            type="button"
            className={laptop ? settings.rowButton : recipes.secondary}
            onClick={() => setOpen(true)}
          >
            Delete account…
          </button>
        </div>
      )}
    </div>
  );

  if (!open) return row;
  return (
    <>
      {row}
      <form
        className={styles.box}
        onSubmit={(e) => void submit(e)}
        aria-labelledby={`${passwordId}-title`}
      >
        <h3 id={`${passwordId}-title`} className={styles.title}>
          Delete your account?
        </h3>
        <ul className={styles.list}>
          <li>Your recipes, photos, notes and drafts are deleted, with your account.</li>
          <li>
            You&rsquo;re signed out everywhere now, and the account is deleted in{" "}
            {ACCOUNT_DELETION.days} days. Sign in before then to keep it.
          </li>
          <li>
            If you&rsquo;re in a family, you leave it, taking your recipes; your notes and stars on
            others&rsquo; recipes go too.
          </li>
        </ul>
        <p>
          <Link href="/settings/export">Download your data</Link> first to keep a copy.
        </p>
        {hasPassword ? (
          <label className={styles.field} htmlFor={passwordId}>
            <span>Your password</span>
            <input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        ) : null}
        {problem ? (
          <p role="alert" className={styles.problem}>
            {PROBLEMS[problem]}{" "}
            {problem === "family_starter" ? (
              <Link href="/settings/family">Open Settings › Family</Link>
            ) : null}
          </p>
        ) : null}
        <div className={styles.buttons}>
          {problem === "sign_in_again" && social ? (
            <button type="button" className={recipes.primary} onClick={signInAgain}>
              Sign in again with {social === "google" ? "Google" : "Apple"}
            </button>
          ) : (
            <button
              type="submit"
              className={recipes.dangerButton}
              disabled={busy || providers === null}
            >
              {busy ? "Deleting…" : "Delete account"}
            </button>
          )}
          <button
            type="button"
            className={styles.cancel}
            onClick={() => {
              setOpen(false);
              setProblem(null);
              setPassword("");
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}
