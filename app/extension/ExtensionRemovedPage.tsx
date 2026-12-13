import { useState } from "react";
import { BROWSER_NAMES, extensionBrowser } from "../../shared/extension";
import { AuthHeader } from "../auth/AuthLayout";
import { useSession } from "../auth/client";
import { Link } from "../router";
import { noteRemoved } from "./setup";
import styles from "../auth/auth.module.css";

/**
 * The page a browser opens when Fennl's button is removed (U60, `EXTENSION_REMOVED_PATH`): noted on
 * this browser, so the Import page says it was removed rather than disabled.
 */
export function ExtensionRemovedPage() {
  useState(noteRemoved);
  const { data: session, isPending } = useSession();
  const browser = extensionBrowser(navigator.userAgent, navigator.maxTouchPoints > 1);
  const name = browser === "none" ? "this browser" : BROWSER_NAMES[browser];
  return (
    <>
      <AuthHeader title="Fennl’s extension was removed">
        <p>
          Your recipes are safe in your account. To import recipes from websites in {name} again,
          add the extension back from Fennl&rsquo;s Import page.
        </p>
      </AuthHeader>
      {isPending ? null : (
        <Link href={session ? "/import" : "/sign-in"} className={styles.button}>
          {session ? "Go to Import" : "Sign in"}
        </Link>
      )}
    </>
  );
}
