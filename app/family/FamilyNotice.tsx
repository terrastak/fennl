import { useEffect, useRef, useState } from "react";
import { useAppSession } from "../auth/offlineSession";
import { firstName } from "../recipes/format";
import type { Departure } from "../sync/dbProtocol";
import { useMembers } from "../sync/useSync";
import { departures, forgetDepartures } from "./departures";
import styles from "./family.module.css";

const recipesText = (n: number) => `${n} ${n === 1 ? "recipe" : "recipes"}`;

/**
 * "Jamie left the family" (G1 part 4, mockup "Someone left the family", owner's choice 9): told
 * once to those staying, over the page, after the sync that dropped the leaver's recipes.
 */
export function FamilyNotice() {
  const userId = useAppSession().data?.user.id;
  // Read again whenever the household changes (someone left: the sync noted it first).
  const members = useMembers();
  // Told: read again (and found empty).
  const [, setTold] = useState(0);
  const shown: Departure[] = userId && members ? departures(userId) : [];
  const dialog = useRef<HTMLDialogElement>(null);

  const count = shown.length;
  useEffect(() => {
    const element = dialog.current;
    if (element && count > 0 && !element.open) element.showModal();
  }, [count]);

  if (shown.length === 0) return null;
  const close = () => {
    if (userId) forgetDepartures(userId);
    dialog.current?.close();
    setTold((n) => n + 1);
  };
  const title = `${shown.map((d) => firstName(d.name)).join(" and ")} left the family`;
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="family-left-title"
      onClose={close}
    >
      <h2 id="family-left-title" className={styles.dialogTitle}>
        {title}
      </h2>
      {shown.map((d) => (
        <p key={d.userId} className={styles.dialogText}>
          {firstName(d.name)}&rsquo;s {recipesText(d.recipes)} went with them.
        </p>
      ))}
      <div className={styles.dialogButtons}>
        <button type="button" className={styles.send} onClick={close} autoFocus>
          OK
        </button>
      </div>
    </dialog>
  );
}
