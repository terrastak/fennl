import { useEffect, useState } from "react";
import type { JoinPreview } from "../../shared/family";
import { AuthHeader } from "../auth/AuthLayout";
import { authClient } from "../auth/client";
import { useAppSession } from "../auth/offlineSession";
import { Link } from "../router";
import authStyles from "../auth/auth.module.css";
import {
  familyProblemText,
  forgetPendingJoin,
  joinFamily,
  previewJoin,
  rememberPendingJoin,
} from "./family";
import styles from "./family.module.css";

/** "Brian Keller" → "Brian". */
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** "Brian, Sarah and Jamie". */
function listed(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Opening a family invite (G1, mockup "Fennl: Family sharing" 2): who invited them and what
 * joining means, then Join the family, or a way to make an account (the invite is enough while
 * sign-up is invite-only, owner's choice 2026-12-09) or sign in, coming back here afterwards.
 */
export function JoinPage({ token }: { token: string }) {
  const { data: session, isPending } = useAppSession();
  const [preview, setPreview] = useState<JoinPreview | null | "loading">("loading");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void previewJoin(token).then((answer) => {
      if (!cancelled) setPreview(answer);
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    // Back here once they've made an account or signed in.
    if (!isPending && !session && preview !== "loading" && preview?.state === "valid") {
      rememberPendingJoin(token);
    }
  }, [isPending, session, preview, token]);

  if (preview === "loading" || isPending) {
    return (
      <p role="status" className="visually-hidden">
        Loading the invite…
      </p>
    );
  }
  if (!preview) {
    return (
      <>
        <AuthHeader title="Join a family" />
        <p role="alert">{familyProblemText("offline")}</p>
      </>
    );
  }
  if (preview.state !== "valid") {
    return (
      <>
        <AuthHeader title="This invite doesn't work" />
        <p>
          {preview.state === "cancelled" || preview.state === "expired"
            ? familyProblemText(preview.state).replace(
                "Ask for a new one.",
                `Ask ${firstName(preview.inviterName ?? "") || "them"} for a new one.`,
              )
            : familyProblemText(preview.state)}
        </p>
        <p className={authStyles.footer}>
          <Link href="/">Open Fennl</Link>
        </p>
      </>
    );
  }

  const inviter = firstName(preview.inviterName ?? "");
  const join = async () => {
    setBusy(true);
    setProblem(null);
    const result = await joinFamily(token);
    if (result.ok) {
      forgetPendingJoin();
      // A fresh start, so the recipe box fetches everyone's recipes for the family.
      window.location.assign("/");
      return;
    }
    setBusy(false);
    setProblem(familyProblemText(result.problem));
  };

  return (
    <div className={styles.join}>
      <AuthHeader title={`${inviter || "Someone"} invited you to their family`}>
        <p>
          Join to share one recipe box with {listed((preview.memberNames ?? []).map(firstName))}.
        </p>
      </AuthHeader>
      <ul className={styles.joinList}>
        <li>
          Your recipes join the family&rsquo;s recipe box. They stay yours, and anyone in the family
          can change them.
        </li>
        <li>Your stars and hearts stay your own. Everyone sees who rated what.</li>
        <li>
          You use the family&rsquo;s Premium. Any Premium of your own waits, and is yours again if
          you leave.
        </li>
        <li>
          You can leave whenever you like. Your recipes go with you, and the family&rsquo;s other
          recipes stay with the family.
        </li>
      </ul>
      {problem ? <p role="alert">{problem}</p> : null}
      {session ? (
        <>
          <div className={styles.joinActions}>
            <button
              type="button"
              className={authStyles.button}
              disabled={busy}
              onClick={() => void join()}
            >
              {busy ? "Joining…" : "Join the family"}
            </button>
            <Link
              href="/"
              onClick={() => forgetPendingJoin()}
              className={authStyles.secondaryButton}
            >
              No thanks
            </Link>
          </div>
          <p className={styles.detail}>
            Signed in as {session.user.email}. Not you?{" "}
            <button
              type="button"
              className={styles.inlineButton}
              onClick={() => {
                rememberPendingJoin(token);
                void authClient.signOut().then(() => {
                  window.location.assign(`/sign-in?next=${encodeURIComponent(`/join/${token}`)}`);
                });
              }}
            >
              Sign in with another account
            </button>
          </p>
        </>
      ) : (
        <div className={styles.joinActions}>
          <Link href={`/sign-up?family=${encodeURIComponent(token)}`} className={authStyles.button}>
            Create an account
          </Link>
          <Link
            href={`/sign-in?next=${encodeURIComponent(`/join/${token}`)}`}
            className={authStyles.secondaryButton}
          >
            I have an account
          </Link>
        </div>
      )}
    </div>
  );
}
