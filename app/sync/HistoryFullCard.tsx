import { useSyncExternalStore } from "react";
import { SUPPORT_EMAIL } from "../../shared/contact";
import styles from "./sync.module.css";
import { useRecipe } from "./useSync";

/**
 * The card saying a recipe's version history is full (U66, owner's words 2026-12-18): shown once,
 * right after the save that first let the recipe's oldest version go (the server says so once per
 * recipe, `PushResponse.historyFull`), until the person closes it. It never names how many
 * versions are kept. Closed in one tab, it closes in the others.
 */
export function HistoryFullCard({ recipeIds }: { recipeIds: string[] }) {
  const closed = useSyncExternalStore(subscribe, readClosed, () => "");
  const recipeId = recipeIds.find((id) => !closed.split(" ").includes(id));
  if (!recipeId) return null;
  return <Card key={recipeId} recipeId={recipeId} />;
}

function Card({ recipeId }: { recipeId: string }) {
  const title = useRecipe(recipeId)?.recipe.title.trim();
  const subject = title ? `More history for “${title}”` : "More recipe history";
  const mail = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
  return (
    <section className={styles.historyCard} aria-labelledby="history-full-title" data-history-full>
      <h2 id="history-full-title">This recipe’s history is full</h2>
      <p>
        Additional changes to this recipe will delete its oldest version in order to save the newest
        one.
      </p>
      <p className={styles.historyCardQuiet}>
        If you need more, email <a href={mail}>{SUPPORT_EMAIL}</a> and we’ll help.
      </p>
      <div className={styles.historyCardButtons}>
        <a className={styles.historyCardMain} href={mail} onClick={() => close(recipeId)}>
          Email support
        </a>
        <button type="button" onClick={() => close(recipeId)}>
          Got it
        </button>
      </div>
    </section>
  );
}

const KEY = "fennl.historyFullClosed";
let memory = "";
const listeners = new Set<() => void>();

function readClosed(): string {
  try {
    return window.localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}

function close(recipeId: string) {
  const ids = [...readClosed().split(" ").filter(Boolean), recipeId].slice(-100);
  memory = ids.join(" ");
  try {
    window.localStorage.setItem(KEY, memory);
  } catch {
    // Private windows may refuse: this tab still remembers.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
