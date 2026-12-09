import { useId, useState, type FormEvent } from "react";
import type { FamilyView } from "../../shared/family";
import { useAppSession } from "../auth/offlineSession";
import {
  cancelInvite,
  familyProblemText,
  renewInvite,
  sendInvite,
  type InviteAnswer,
} from "./family";
import { FamilyChanges, type Asking } from "./FamilyChanges";
import styles from "./family.module.css";

/** "Sarah" → "S": each person's circle in the list. */
const initial = (name: string) => name.trim().charAt(0).toUpperCase() || "?";

const shortDate = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * Settings › Family (G1, owner's choices 2026-12-09, mockup "Fennl: Family sharing" 1): who's in
 * it, the invites waiting, and Invite someone by email or a copied link. Only the person who
 * started it (or was handed it) invites; the family is made with the first invite.
 */
export function FamilyPart({ view, reload }: { view: FamilyView; reload: () => Promise<void> }) {
  const me = useAppSession().data?.user;
  const family = view.family;
  const members =
    family?.members ??
    (me
      ? [{ userId: me.id, name: me.name, isYou: true, isStarter: true, joinedAt: 0, recipes: -1 }]
      : []);
  const starter = family ? family.members.some((m) => m.isYou && m.isStarter) : view.canStart;
  const invites = family?.invites ?? [];
  const max = family?.maxMembers ?? 4;
  const used = members.length + invites.length;
  const full = max !== null && used >= max;

  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  // What just happened, in a line kept for it under the invite box (nothing moves, U29).
  const [said, setSaid] = useState<{ text: string; problem: boolean } | null>(null);
  // Leaving, removing, handing over or ending: the question being asked (G1 part 4).
  const [asking, setAsking] = useState<Asking | null>(null);
  const inputId = useId();

  const told = (result: InviteAnswer, done: (link: string, emailed: boolean) => string) => {
    if (result.ok) setSaid({ text: done(result.link, result.emailed), problem: false });
    else setSaid({ text: familyProblemText(result.problem), problem: true });
  };

  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      return true;
    } catch {
      return false;
    }
  };

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim()) return;
    setBusy("send");
    setSaid(null);
    const result = await sendInvite(email.trim());
    told(result, (_, emailed) =>
      emailed
        ? `Invite sent to ${email.trim()}.`
        : `Fennl couldn't send the email just now. Copy the invite link instead.`,
    );
    if (result.ok) setEmail("");
    await reload();
    setBusy(null);
  };

  const copyLink = async () => {
    setBusy("link");
    setSaid(null);
    const result = await sendInvite("");
    if (result.ok && !(await copy(result.link))) {
      setSaid({ text: `Couldn't copy it. The link: ${result.link}`, problem: false });
    } else {
      told(result, () => "Invite link copied. It works once and for 7 days.");
    }
    await reload();
    setBusy(null);
  };

  const again = async (id: string, to: string) => {
    setBusy(id);
    setSaid(null);
    const result = await renewInvite(id);
    if (result.ok && !to) {
      const copied = await copy(result.link);
      setSaid({
        text: copied ? "A new invite link is copied." : `The new link: ${result.link}`,
        problem: false,
      });
    } else {
      told(result, (_, emailed) =>
        emailed ? `Sent again to ${to}.` : "Fennl couldn't send the email just now.",
      );
    }
    await reload();
    setBusy(null);
  };

  const cancel = async (id: string) => {
    setBusy(id);
    setSaid(null);
    const ok = await cancelInvite(id);
    if (!ok) setSaid({ text: "Couldn't cancel it. Try again.", problem: true });
    await reload();
    setBusy(null);
  };

  return (
    <div className={styles.part}>
      <p className={styles.intro}>
        Everyone here sees one recipe box. Each recipe stays with the person who added it.
        {max !== null ? ` ${used} of ${max} places used.` : null}
      </p>
      <ul className={styles.people} aria-label="Who's in the family">
        {members.map((m) => (
          <li key={m.userId} className={styles.person}>
            <span className={styles.circle} aria-hidden="true">
              {initial(m.name)}
            </span>
            <span className={styles.who}>
              <span className={styles.name}>
                {m.name}
                {m.isYou ? " (you)" : ""}
              </span>
              <span className={styles.detail}>
                {/* Whoever organizes it now, the starter or whoever it was handed to (owner's
                    choice 2026-12-09). */}
                {m.isStarter
                  ? m.isYou
                    ? "You organize this family"
                    : "Organizes the family"
                  : `Joined ${shortDate(m.joinedAt)}`}
                {m.recipes >= 0 ? ` · ${m.recipes} ${m.recipes === 1 ? "recipe" : "recipes"}` : ""}
              </span>
            </span>
            {family && starter && !m.isYou ? (
              <span className={styles.actions}>
                <button
                  type="button"
                  className={styles.quietMuted}
                  onClick={() => setAsking({ kind: "remove", userId: m.userId })}
                >
                  Remove…<span className="visually-hidden"> {m.name}</span>
                </button>
              </span>
            ) : null}
          </li>
        ))}
        {invites.map((i) => (
          <li key={i.id} className={styles.person}>
            <span className={`${styles.circle} ${styles.waiting}`} aria-hidden="true" />
            <span className={styles.who}>
              <span className={styles.name}>{i.email || "An invite link"}</span>
              <span className={styles.detail}>
                Invited {shortDate(i.createdAt)} · waiting to join
              </span>
            </span>
            <span className={styles.actions}>
              <button
                type="button"
                className={styles.quiet}
                disabled={busy !== null}
                onClick={() => void again(i.id, i.email)}
              >
                {i.email ? "Send again" : "New link"}
              </button>
              <button
                type="button"
                className={styles.quietMuted}
                disabled={busy !== null}
                onClick={() => void cancel(i.id)}
              >
                Cancel invite
              </button>
            </span>
          </li>
        ))}
      </ul>
      {starter ? (
        <section className={styles.invite} aria-labelledby={`${inputId}-h`}>
          <h3 id={`${inputId}-h`} className={styles.inviteTitle}>
            Invite someone
          </h3>
          {full ? (
            <p className={styles.detail}>The family is full.</p>
          ) : (
            <>
              <form className={styles.inviteRow} onSubmit={(e) => void invite(e)}>
                <label htmlFor={inputId} className="visually-hidden">
                  Their email address
                </label>
                <input
                  id={inputId}
                  type="email"
                  className={styles.input}
                  placeholder="Their email address"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <button type="submit" className={styles.send} disabled={busy !== null}>
                  {busy === "send" ? "Sending…" : "Send invite"}
                </button>
              </form>
              <p className={styles.detail}>
                They get an email with a Join link. Or{" "}
                <button
                  type="button"
                  className={styles.inlineButton}
                  disabled={busy !== null}
                  onClick={() => void copyLink()}
                >
                  copy an invite link
                </button>{" "}
                to text it to them. A link works once and for 7 days.
              </p>
            </>
          )}
        </section>
      ) : null}
      <p
        role="status"
        className={`${styles.said} ${said?.problem ? styles.problem : ""}`}
        aria-live="polite"
      >
        {said?.text ?? ""}
      </p>
      {family ? (
        <div className={styles.changes}>
          {starter ? (
            <>
              {family.members.length > 1 ? (
                <button
                  type="button"
                  className={styles.quiet}
                  onClick={() => setAsking({ kind: "hand" })}
                >
                  Hand the family to someone else…
                </button>
              ) : null}
              <button
                type="button"
                className={styles.quiet}
                onClick={() => setAsking({ kind: "end" })}
              >
                End the family…
              </button>
            </>
          ) : (
            <button
              type="button"
              className={styles.quiet}
              onClick={() => setAsking({ kind: "leave" })}
            >
              Leave the family…
            </button>
          )}
        </div>
      ) : null}
      {family ? (
        <FamilyChanges
          key={asking ? JSON.stringify(asking) : "none"}
          family={family}
          asking={asking}
          ownPremium={family.ownPremium}
          onClose={() => setAsking(null)}
          reload={reload}
        />
      ) : null}
    </div>
  );
}
