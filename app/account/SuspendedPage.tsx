import { useState } from "react";
import { SUPPORT_EMAIL } from "../../shared/contact";
import { AuthHeader } from "../auth/AuthLayout";
import { authClient } from "../auth/client";
import styles from "../auth/auth.module.css";
import { navigate } from "../navigation";

// What a suspended person sees once signed in (H2 part 3, owner's choices 2026-12-10): that the
// account is suspended, what the admin told them, how to reach support, and Download your
// recipes, unless the admin left "illegal content" ticked. Nothing else of Fennl opens.

export function SuspendedPage({
  message,
  canDownload,
}: {
  message: string | null;
  canDownload: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    await authClient.signOut().catch(() => undefined);
    navigate("/sign-in", { replace: true });
  };
  return (
    <>
      <AuthHeader title="Your account is suspended">
        <p>Your Fennl account has been suspended for breaking Fennl&rsquo;s terms of service.</p>
      </AuthHeader>
      <div className={styles.stack}>
        {message ? <p>{message}</p> : null}
        <p>
          If you think this is a mistake, write to{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
        </p>
        {canDownload ? (
          <a className={styles.button} href="/api/export" download>
            Download your recipes
          </a>
        ) : null}
        <button
          type="button"
          className={canDownload ? styles.secondaryButton : styles.button}
          onClick={() => void signOut()}
          disabled={busy}
        >
          {busy ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </>
  );
}
