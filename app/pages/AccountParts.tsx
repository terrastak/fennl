import { useEffect, useId, useState, type FormEvent } from "react";
import type { Entitlements } from "../../shared/entitlements";
import { authClient, useSession } from "../auth/client";
import { DeleteAccount } from "../account/DeleteAccount";
import { EmailSection } from "../account/EmailSection";
import { UsageCard } from "../limits/Usage";
import { codeErrorMessage } from "../auth/signUpCode";
import { navigate } from "../navigation";
import { ACCOUNT_ICONS } from "../account/accountIcons";
import { usePointer } from "../recipes/usePointer";
import { familyLine, planName, planStatus, type FamilySummary } from "./plan";
import { CHECK, RowIcon, SettingsRow } from "./SettingsRow";
import acc from "./AccountPage.module.css";
import settings from "./SettingsPage.module.css";
import styles from "./pages.module.css";

// Settings' Account and Plan and usage parts (U37, owner's choices 2026-12-02): what was the
// Account page, each thing shown once. Account is the person (name, email, how they sign in,
// Sign out); Plan and usage the plan, the Family, each limit with its use, and Have a code?.

const PROVIDER_NAMES: Record<string, string> = {
  credential: "Email and password",
  google: "Google",
  apple: "Apple",
};

/** The account's name, email, how it signs in, and Sign out. */
export function AccountPart() {
  const { data: session } = useSession();
  const [methods, setMethods] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const laptop = usePointer();

  useEffect(() => {
    let cancelled = false;
    void authClient.listAccounts().then(({ data }) => {
      if (!cancelled && data)
        setMethods(data.map((a) => PROVIDER_NAMES[a.providerId] ?? a.providerId));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const signOut = async () => {
    setBusy(true);
    await authClient.signOut();
    navigate("/sign-in", { replace: true });
  };

  if (!session) return null;
  const signIn = methods ? methods.join(", ") : "…";

  if (laptop) {
    return (
      <>
        <div className={`${settings.box} ${acc.box} ${acc.partBox}`}>
          <SettingsRow name="Name" help={<p className={settings.help}>{session.user.name}</p>} />
          <EmailSection inPart />
          <SettingsRow name="Sign in with" help={<p className={settings.help}>{signIn}</p>} />
        </div>
        <div className={`${settings.box} ${acc.box}`}>
          <SettingsRow
            name="Sign out"
            help={
              <p className={settings.help}>On this device. Your recipes stay in your account.</p>
            }
          >
            <button type="button" className={settings.rowButton} onClick={signOut} disabled={busy}>
              <RowIcon path={ACCOUNT_ICONS.signOut} />
              {busy ? "Signing out…" : "Sign out"}
            </button>
          </SettingsRow>
          <DeleteAccount laptop />
        </div>
      </>
    );
  }

  return (
    <>
      <section className={styles.card} aria-label="Your account">
        <dl className={styles.details}>
          <div>
            <dt>Name</dt>
            <dd>{session.user.name}</dd>
          </div>
          <div>
            <dt>Sign in with</dt>
            <dd>{signIn}</dd>
          </div>
        </dl>
      </section>
      <EmailSection inPart />
      <section className={`${styles.card} ${styles.stacked}`} aria-label="Sign out">
        <p>On this device. Your recipes stay in your account.</p>
        <button type="button" className={styles.button} onClick={signOut} disabled={busy}>
          {busy ? "Signing out…" : "Sign out"}
        </button>
      </section>
      <section className={`${styles.card} ${styles.stacked}`} aria-label="Delete account">
        <DeleteAccount laptop={false} />
      </section>
    </>
  );
}

/** The plan, the Family, each limit with how much is used, and Have a code?. */
export function PlanPart() {
  const [family, setFamily] = useState<FamilySummary | null>(null);
  const [plan, setPlan] = useState<Entitlements | null>(null);
  const laptop = usePointer();

  // Opened from a photo email's button (U26): tell Fennl, so the console shows it was used, and
  // take the ref out of the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("email");
    if (!ref) return;
    void fetch("/api/account/email-link", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ref }),
    }).catch(() => {});
    params.delete("email");
    const rest = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${rest ? `?${rest}` : ""}`,
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/household")
      .then((res) => (res.ok ? (res.json() as Promise<FamilySummary>) : null))
      .then((body) => {
        if (!cancelled && body) setFamily(body);
      })
      .catch(() => {});
    fetch("/api/entitlements")
      .then((res) => (res.ok ? (res.json() as Promise<Entitlements>) : null))
      .then((body) => {
        if (!cancelled && body) setPlan(body);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const status = plan ? planStatus(plan) : null;
  const familyWords = family ? familyLine(family) : "…";

  if (laptop) {
    return (
      <>
        {/* The plan's card keeps its height while it loads, so nothing under it moves. */}
        <div className={acc.planCard} aria-live="polite">
          <h3 className={acc.planCardName}>
            <span className="visually-hidden">Your plan: </span>
            {plan ? planName(plan) : "\u00a0"}
          </h3>
          <p className={acc.planCardStatus}>{status ?? "\u00a0"}</p>
        </div>
        <div className={`${settings.box} ${acc.box} ${acc.partBox}`}>
          <SettingsRow name="Family" help={<p className={settings.help}>{familyWords}</p>} />
        </div>
        <UsageCard
          className={`${settings.section ?? ""} ${acc.partUsage}`}
          inPart
          after={<CodeSection onUsed={setPlan} laptop />}
        />
      </>
    );
  }

  return (
    <>
      <section className={`${styles.card} ${styles.stacked}`} aria-labelledby="plan-title">
        <p className={styles.eyebrow} aria-hidden="true">
          Your plan
        </p>
        <h2 id="plan-title">
          <span className="visually-hidden">Your plan: </span>
          {plan ? planName(plan) : "…"}
        </h2>
        {status ? <p>{status}</p> : null}
        <dl className={styles.details}>
          <div>
            <dt>Family</dt>
            <dd>{familyWords}</dd>
          </div>
        </dl>
      </section>
      <UsageCard
        className={`${styles.card} ${styles.stacked}`}
        inPart
        after={<CodeSection onUsed={setPlan} />}
      />
    </>
  );
}

/** "Have a code?": an invite or promo code that gives this household Premium. */
function CodeSection({
  onUsed,
  laptop = false,
}: {
  onUsed: (plan: Entitlements) => void;
  laptop?: boolean;
}) {
  const id = useId();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/codes/redeem", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: code.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as unknown;
      if (res.ok) {
        const plan = body as Entitlements;
        onUsed(plan);
        setCode("");
        setMessage({ kind: "success", text: `Done. You now have ${planName(plan)}.` });
      } else {
        setMessage({ kind: "error", text: codeErrorMessage(body, res.status) });
      }
    } catch {
      setMessage({ kind: "error", text: "We couldn't reach Fennl. Check your connection." });
    } finally {
      setBusy(false);
    }
  };

  if (laptop) {
    // The box and a soft grey Use code on one row; the answer just under it, a short red line
    // with a warning sign when the code didn't work.
    return (
      <section className={settings.section} aria-label="Have a code?">
        <div className={`${settings.box} ${acc.box}`}>
          <SettingsRow
            name="Have a code?"
            labelFor={`${id}-code`}
            help={
              <p className={settings.help}>Invite and promo codes add Premium to your account.</p>
            }
          >
            <form className={acc.codeForm} onSubmit={submit}>
              <input
                id={`${id}-code`}
                className={acc.codeInput}
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                required
                value={code}
                aria-invalid={message?.kind === "error" ? true : undefined}
                aria-describedby={message ? `${id}-message` : undefined}
                onChange={(e) => setCode(e.target.value)}
              />
              <button type="submit" className={acc.softButton} disabled={busy}>
                {busy ? "Checking…" : "Use code"}
              </button>
            </form>
          </SettingsRow>
          {message ? (
            <p
              id={`${id}-message`}
              role={message.kind === "error" ? "alert" : "status"}
              className={message.kind === "error" ? acc.codeError : acc.codeDone}
            >
              <RowIcon
                path={message.kind === "error" ? ACCOUNT_ICONS.alert : CHECK}
                className={acc.codeIcon}
              />
              {message.text}
            </p>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section className={`${styles.card} ${styles.stacked}`} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Have a code?</h2>
      <p>Invite and promo codes add Premium to your account.</p>
      <form className={styles.codeForm} onSubmit={submit}>
        <div className={styles.field}>
          <label htmlFor={`${id}-code`}>Code</label>
          <input
            id={`${id}-code`}
            className={styles.input}
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <button type="submit" className={styles.button} disabled={busy}>
          {busy ? "Checking…" : "Use code"}
        </button>
      </form>
      {message ? (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={message.kind === "error" ? styles.error : styles.success}
        >
          {message.text}
        </p>
      ) : null}
    </section>
  );
}
