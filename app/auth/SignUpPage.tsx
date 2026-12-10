import { useState, type FormEvent } from "react";
import { PRIVACY_PATH, TERMS_PATH } from "../legal/legal";
import { navigate, queryParam } from "../navigation";
import { Link } from "../router";
import { AuthHeader } from "./AuthLayout";
import { AFTER_VERIFY_PATH, authClient } from "./client";
import { Field, FormError } from "./fields";
import { authErrorMessage, linkErrorMessage } from "./messages";
import { rememberPendingEmail } from "./pendingEmail";
import { ProviderButtons } from "./ProviderButtons";
import { checkSignUpCode, passFamilyInvite } from "./signUpCode";
import { useSignInMethods } from "./useSignInMethods";
import styles from "./auth.module.css";

export function SignUpPage() {
  const methods = useSignInMethods();
  const { signUpCodeRequired } = methods;
  // Only insist on a code here once the server has said one is needed. Before that, the server's
  // own check answers (it refuses sign-up without a code while sign-up is invite-only).
  const codeMandatory = signUpCodeRequired && methods.loaded;
  const [code, setCode] = useState(() => queryParam("code") ?? "");
  // From a family invite (G1): the invite is enough to make an account, no code needed (owner's
  // choice 2026-12-09); the server checks it again as the account is made.
  const familyToken = queryParam("family");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // Google or Apple can send people back here with an error in the address.
  const [error, setError] = useState<string | null>(() => linkErrorMessage(queryParam("error")));

  /** Checks the code with the server first. False (with a message shown) if it can't be used. */
  const codeReady = async (): Promise<boolean> => {
    if (familyToken) {
      const ok = await passFamilyInvite(familyToken);
      if (!ok) setError("This family invite no longer works. Ask for a new one.");
      return ok;
    }
    if (codeMandatory && !code.trim()) {
      setError("Fennl is invite-only for now. Enter your invite code to create an account.");
      return false;
    }
    const problem = await checkSignUpCode(code);
    if (problem) setError(problem);
    return problem === null;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    if (!(await codeReady())) {
      setBusy(false);
      return;
    }
    const { error: failure } = await authClient.signUp.email({
      name: name.trim(),
      email,
      password,
      callbackURL: AFTER_VERIFY_PATH,
    });
    setBusy(false);
    if (failure) {
      setError(authErrorMessage(failure));
      return;
    }
    rememberPendingEmail(email);
    navigate("/check-email");
  };

  return (
    <>
      <AuthHeader title="Create your account" note="Welcome to Fennl">
        {familyToken ? <p>Then you&rsquo;ll join the family you were invited to.</p> : null}
      </AuthHeader>
      <FormError message={error} />
      <form className={styles.form} onSubmit={submit}>
        {familyToken ? null : (
          <Field
            label={signUpCodeRequired ? "Invite code" : "Promo code (optional)"}
            type="text"
            name="code"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required={codeMandatory}
            hint={
              signUpCodeRequired
                ? "Fennl is invite-only for now. Your code is in your invite."
                : undefined
            }
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
        <Field
          label="Your name"
          type="text"
          name="name"
          autoComplete="name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Field
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          label="Password"
          type="password"
          name="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          hint="At least 8 characters."
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit" className={styles.button} disabled={busy}>
          {busy ? "Creating your account…" : "Create account"}
        </button>
        {/* H2 (owner's choices 2026-12-09): no tick box, no birth date asked; the minimum age is in
            the terms and policy only (owner's choice 2026-12-10). */}
        <p className={styles.agree}>
          By creating an account, you agree to Fennl&rsquo;s{" "}
          <Link href={TERMS_PATH}>Terms of Service</Link> and acknowledge our{" "}
          <Link href={PRIVACY_PATH}>Privacy Policy</Link>.
        </p>
      </form>
      <ProviderButtons
        returnTo="/sign-up"
        beforeStart={async () => {
          setError(null);
          return codeReady();
        }}
      />
      <p className={styles.footer}>
        Already have an account?{" "}
        <Link
          href={
            familyToken ? `/sign-in?next=${encodeURIComponent(`/join/${familyToken}`)}` : "/sign-in"
          }
        >
          Sign in
        </Link>
      </p>
    </>
  );
}
