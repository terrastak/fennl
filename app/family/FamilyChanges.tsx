import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { FamilyMember, FamilyView } from "../../shared/family";
import { firstName } from "../recipes/format";
import { activeSyncClient } from "../sync/useSync";
import { removedByMe } from "./departures";
import {
  endFamily,
  familyChangeText,
  handFamilyOver,
  leaveFamily,
  removeFromFamily,
} from "./family";
import styles from "./family.module.css";

// Leaving, removing, handing over and ending a family (G1 part 4, owner's choices 9 to 11, 15
// and 16; mockups "Fennl: Family sharing", 2026-12-09). Each asks first, over the page; each
// person keeps only the recipes they added, and nobody keeps copies of anyone else's.

export type Asking =
  { kind: "leave" } | { kind: "remove"; userId: string } | { kind: "hand" } | { kind: "end" };

const recipesText = (n: number) => `${n} ${n === 1 ? "recipe" : "recipes"}`;
const shortDate = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** "Sarah and Jamie", "Sarah, Jamie and Alex". */
function names(list: string[]): string {
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

function Ask({
  title,
  children,
  action,
  busy,
  problem,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  action: string;
  busy: boolean;
  problem: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onClose={onClose}>
      <h2 id={titleId} className={styles.dialogTitle}>
        {title}
      </h2>
      {children}
      {/* Kept from the start, so a problem showing moves nothing (U29). */}
      <p role="alert" className={`${styles.said} ${styles.problem}`}>
        {problem}
      </p>
      <div className={styles.dialogButtons}>
        <button type="button" className={styles.send} disabled={busy} onClick={onConfirm}>
          {action}
        </button>
        <button type="button" className={styles.cancel} onClick={() => dialog.current?.close()}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}

/** The question being asked, if any, and what happens once it's answered. */
export function FamilyChanges({
  family,
  asking,
  ownPremium,
  onClose,
  reload,
}: {
  family: NonNullable<FamilyView["family"]>;
  asking: Asking | null;
  ownPremium: NonNullable<FamilyView["family"]>["ownPremium"];
  onClose: () => void;
  reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const me = family.members.find((m) => m.isYou);
  const starter = family.members.find((m) => m.isStarter);
  const others = family.members.filter((m) => !m.isYou);
  const [to, setTo] = useState(others[0]?.userId ?? "");
  const [leaveToo, setLeaveToo] = useState(false);
  if (!asking || !me) return null;

  const close = () => {
    setProblem("");
    setBusy(false);
    onClose();
  };
  /** Back to "/" with the household it's in now: the app fetches its recipe box again. */
  const startAgain = () => window.location.assign("/");
  const run = async (act: () => Promise<true | string>, after: () => void | Promise<void>) => {
    setBusy(true);
    setProblem("");
    const done = await act();
    if (done !== true) {
      setProblem(familyChangeText(done));
      setBusy(false);
      return;
    }
    await after();
  };

  switch (asking.kind) {
    case "leave":
      return (
        <Ask
          title={`Leave ${starter ? `${firstName(starter.name)}'s` : "the"} family?`}
          action="Leave the family"
          busy={busy}
          problem={problem}
          onClose={close}
          onConfirm={() => void run(leaveFamily, startAgain)}
        >
          <ul className={styles.dialogList}>
            <li>
              Your {recipesText(me.recipes)} {me.recipes === 1 ? "goes" : "go"} with you, back to
              your own recipe box.
            </li>
            <li>The family&rsquo;s other recipes stay with the family.</li>
            <li>
              {ownPremium
                ? ownPremium.until
                  ? `Your own Premium (until ${shortDate(ownPremium.until)}) is yours again.`
                  : "Your own Premium is yours again."
                : "You'll be on Fennl Free: your recipes stay yours, adding more needs Premium, and your photos are kept for 90 days."}
            </li>
          </ul>
        </Ask>
      );
    case "remove": {
      const who = family.members.find((m) => m.userId === asking.userId);
      if (!who) return null;
      const first = firstName(who.name);
      return (
        <Ask
          title={`Remove ${first} from the family?`}
          action={`Remove ${first}`}
          busy={busy}
          problem={problem}
          onClose={close}
          onConfirm={() =>
            void run(
              () => removeFromFamily(who.userId),
              async () => {
                removedByMe(me.userId, who.userId);
                await reload();
                void activeSyncClient()?.syncNow();
                close();
              },
            )
          }
        >
          <ul className={styles.dialogList}>
            <li>
              {first}&rsquo;s {recipesText(who.recipes)} {who.recipes === 1 ? "goes" : "go"} with
              them, back to their own recipe box.
            </li>
            <li>{first} gets an email saying so.</li>
          </ul>
        </Ask>
      );
    }
    case "hand": {
      const taker = others.find((m) => m.userId === to) ?? others[0];
      if (!taker) return null;
      return (
        <Ask
          title="Hand the family to someone else"
          action={`Hand it to ${firstName(taker.name)}`}
          busy={busy}
          problem={problem}
          onClose={close}
          onConfirm={() =>
            void run(
              () => handFamilyOver(taker.userId, leaveToo),
              async () => {
                if (leaveToo) return startAgain();
                await reload();
                close();
              },
            )
          }
        >
          <p className={styles.dialogText}>
            They&rsquo;ll invite and remove people, and once Fennl has paid plans, they&rsquo;ll pay
            for it. Everyone&rsquo;s recipes stay as they are, and the family keeps its Premium.
          </p>
          <fieldset className={styles.choiceGroup}>
            <legend>Who takes it over?</legend>
            {others.map((m: FamilyMember) => (
              <label key={m.userId}>
                <input
                  type="radio"
                  name="family-taker"
                  checked={taker.userId === m.userId}
                  onChange={() => setTo(m.userId)}
                />
                {firstName(m.name)}
              </label>
            ))}
          </fieldset>
          <fieldset className={styles.choiceGroup}>
            <legend>And you?</legend>
            <label>
              <input
                type="radio"
                name="family-stay"
                checked={!leaveToo}
                onChange={() => setLeaveToo(false)}
              />
              Stay in the family
            </label>
            <label>
              <input
                type="radio"
                name="family-stay"
                checked={leaveToo}
                onChange={() => setLeaveToo(true)}
              />
              Leave the family, taking my {recipesText(me.recipes)}
            </label>
          </fieldset>
          <p className={styles.detail}>
            {firstName(taker.name)} gets an email saying they now look after the family.
          </p>
        </Ask>
      );
    }
    case "end": {
      const keeps = [
        `You keep your ${recipesText(me.recipes)}`,
        ...others.map((m) => `${firstName(m.name)} keeps ${m.recipes}`),
      ];
      return (
        <Ask
          title="End the family?"
          action="End the family"
          busy={busy}
          problem={problem}
          onClose={close}
          onConfirm={() => void run(endFamily, startAgain)}
        >
          <ul className={styles.dialogList}>
            <li>Everyone goes back to their own recipe box, with only the recipes they added.</li>
            <li>{names(keeps)}.</li>
            {others.length > 0 ? (
              <li>
                {names(others.map((m) => firstName(m.name)))} {others.length === 1 ? "gets" : "get"}{" "}
                an email saying so.
              </li>
            ) : null}
            <li className={styles.danger}>
              This can&rsquo;t be undone. To share again, start a new family.
            </li>
          </ul>
        </Ask>
      );
    }
  }
}
