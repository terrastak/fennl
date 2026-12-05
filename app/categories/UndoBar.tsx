import { useRef } from "react";
import styles from "./categories.module.css";
import type { Done } from "./useUndoable";

// The last category change, which can be taken back ("Added 3 recipes to Desserts. Undo").

export function UndoBar({
  done,
  failed,
  onUndo,
  disabled = false,
  inline = false,
}: {
  done: Done | null;
  failed: boolean;
  onUndo: () => void;
  disabled?: boolean;
  /** Within a line of the page (the recipe list's count line on a computer, U36): a small pill
   * that takes the line's room left over, its words cut short rather than wrapping, so it never
   * pushes anything down. */
  inline?: boolean;
}) {
  const message = useRef<HTMLParagraphElement>(null);
  return (
    // Always there, so screen readers hear the message when it appears.
    <div
      className={
        inline
          ? `${styles.undoInline} ${done || failed ? styles.undoInlineShown : ""}`
          : done || failed
            ? styles.undoBar
            : undefined
      }
      data-undo-inline={inline && (done || failed) ? "" : undefined}
    >
      {/* Undo goes away once used: the focus moves to the message ("Undone."), which stays, so
          the next Tab carries on from here rather than from the top of the page. */}
      <p role="status" ref={message} tabIndex={-1}>
        {failed ? "That couldn’t be saved just now. Please try again." : (done?.message ?? "")}
      </p>
      {done && done.undo.length > 0 && !failed ? (
        <button
          type="button"
          className={styles.undoButton}
          onClick={() => {
            message.current?.focus();
            onUndo();
          }}
          disabled={disabled}
        >
          Undo
        </button>
      ) : null}
    </div>
  );
}
