import { useState } from "react";
import { navigate } from "../navigation";
import { LaptopIcon } from "../recipes/LaptopIcon";
import { LAPTOP_ICONS } from "../recipes/laptopIcons";
import styles from "../recipes/recipes.module.css";
import { removeImported } from "./autoSave";

// The recipe page just after Fennl's button in the browser saved it by itself (U55 part 2, owner's
// choice 2026-12-08: the saved recipe opens rather than the review screen): a strip at the top,
// "Saved from seriouseats.com.", with Undo (which removes it completely, as if never imported)
// and ✕. It shows while the page's address says `?saved`, so it's there from the first drawing.

export function SavedStrip({
  recipeId,
  site,
  editable,
}: {
  recipeId: string;
  site: string | null;
  editable: boolean;
}) {
  const [state, setState] = useState<"saved" | "removing" | "failed">("saved");
  const undo = async () => {
    setState("removing");
    if (await removeImported(recipeId)) navigate("/", { replace: true });
    else setState("failed");
  };
  return (
    <div className={`${styles.draftStrip} ${styles.savedStrip}`} data-saved-strip>
      <LaptopIcon path={LAPTOP_ICONS.check} className={styles.savedStripIcon} />
      <p role={state === "failed" ? "alert" : undefined}>
        {state === "failed"
          ? "Couldn’t undo just now. Please try again."
          : site
            ? `Saved from ${site}.`
            : "Saved to your recipes."}
      </p>
      <div className={styles.draftStripButtons}>
        <button
          type="button"
          className={styles.continueEditing}
          disabled={!editable || state === "removing"}
          onClick={() => void undo()}
        >
          <LaptopIcon path={LAPTOP_ICONS.undo} />
          Undo
        </button>
        <button
          type="button"
          aria-label="Close"
          onClick={() => navigate(`/recipes/${recipeId}`, { replace: true })}
        >
          <LaptopIcon path={LAPTOP_ICONS.x} />
        </button>
      </div>
    </div>
  );
}
