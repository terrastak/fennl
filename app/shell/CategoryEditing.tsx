import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { within, type CategoryNode } from "../categories/tree";
import { moveFocus, useInWindow } from "../recipes/menuKeys";
import menuStyles from "../recipes/columnMenus.module.css";
import styles from "./categoryEditing.module.css";

// Editing categories in the left panel on a laptop (U47, owner's choices 2026-12-07): "+ Add" in
// the heading opens a name box where the new category will go; a slow second click on the picked
// category, F2 or Rename in its right-click menu turns its name into a box; Delete… asks under it,
// floating over the list so nothing moves, and Undo then shows in place of the heading.

const EDGE = 8;

/** The right-click menu on a category. */
export function CategoryMenu({
  x,
  y,
  node,
  onRename,
  onAddInside,
  onDelete,
  onClose,
}: {
  x: number;
  y: number;
  node: CategoryNode;
  onRename: () => void;
  onAddInside: () => void;
  onDelete: () => void;
  /** Closed; `refocus` when by the keyboard, so the focus goes back to the category. */
  onClose: (refocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const at = useInWindow(menu, x, y);

  useEffect(() => {
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, []);

  // A click anywhere else, scrolling or the window changing closes it.
  useEffect(() => {
    const away = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) onClose(false);
    };
    const gone = () => onClose(false);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("scroll", gone, { passive: true, capture: true });
    window.addEventListener("resize", gone);
    window.addEventListener("blur", gone);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("scroll", gone, true);
      window.removeEventListener("resize", gone);
      window.removeEventListener("blur", gone);
    };
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    moveFocus(menu.current, event, document.activeElement);
  };
  const item = (words: ReactNode, act: () => void, danger = false) => (
    <button
      type="button"
      role="menuitem"
      className={`${menuStyles.item} ${danger ? styles.danger : ""}`}
      tabIndex={-1}
      onClick={() => {
        onClose(false);
        act();
      }}
    >
      <span className={menuStyles.itemWords}>{words}</span>
    </button>
  );

  return createPortal(
    <div
      ref={menu}
      role="menu"
      aria-label={node.name}
      className={menuStyles.menu}
      style={{ left: at.left, top: at.top }}
      data-popup-open=""
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {item("Rename", onRename)}
      {item("Add a category inside", onAddInside)}
      <hr className={menuStyles.rule} />
      {item("Delete…", onDelete, true)}
    </div>,
    document.body,
  );
}

/**
 * The name box, in a category's row (renaming) or in a row of its own (adding). Enter or a click
 * elsewhere keeps the name, Escape leaves it; a note under it, floating over the rows below,
 * says what's wrong or what it joins.
 */
export function NameBox({
  label,
  value,
  note,
  problem,
  onChange,
  onSave,
  onCancel,
}: {
  label: string;
  value: string;
  /** Said under the box: a problem (`problem`), or what saving does. */
  note: string;
  problem: boolean;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  const noteId = useId();
  const left = useRef(false);
  useLayoutEffect(() => {
    box.current?.focus();
    box.current?.select();
  }, []);
  const leave = (save: boolean) => {
    if (left.current) return;
    left.current = true;
    if (save) onSave();
    else onCancel();
  };
  return (
    <span className={styles.nameBox}>
      <input
        ref={box}
        className={styles.input}
        aria-label={label}
        aria-invalid={problem || undefined}
        aria-describedby={note ? noteId : undefined}
        value={value}
        maxLength={200}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            if (problem) return;
            leave(true);
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            leave(false);
          }
        }}
        onBlur={() => leave(!problem)}
      />
      {note ? (
        <span id={noteId} className={`${styles.note} ${problem ? styles.problem : ""}`}>
          {note}
        </span>
      ) : null}
    </span>
  );
}

/** "Delete Desserts?", under the category and over the rows after it. */
export function DeleteQuestion({
  node,
  row,
  onDelete,
  onCancel,
}: {
  node: CategoryNode;
  /** The category's row: the question opens under it. */
  row: HTMLElement;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const inside = within(node).length - 1;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = row.getBoundingClientRect();
    const size = el.getBoundingClientRect();
    const below = r.bottom + 4;
    const top = below + size.height > window.innerHeight - EDGE ? r.top - size.height - 4 : below;
    setAt({ left: Math.max(EDGE, r.left + 16), top: Math.max(EDGE, top) });
  }, [row]);

  useEffect(() => {
    if (at) box.current?.querySelector<HTMLElement>("button")?.focus();
  }, [at]);

  useEffect(() => {
    const away = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) onCancel();
    };
    const gone = () => onCancel();
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("scroll", gone, { passive: true, capture: true });
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("scroll", gone, true);
      window.removeEventListener("resize", gone);
    };
  }, [onCancel]);

  return createPortal(
    <div
      ref={box}
      role="alertdialog"
      aria-label={`Delete ${node.name}?`}
      aria-describedby="delete-category-note"
      className={styles.question}
      style={at ?? { left: -9999, top: 0 }}
      data-popup-open=""
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        } else if (event.key === "Tab") {
          // Kept between Delete and Cancel while it's open.
          const buttons = [...(box.current?.querySelectorAll("button") ?? [])];
          const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
          event.preventDefault();
          buttons[(at + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
        }
      }}
    >
      <p className={styles.questionTitle}>
        Delete {node.name}
        {inside > 0
          ? ` and the ${inside} ${inside === 1 ? "category" : "categories"} inside it`
          : ""}
        ?
      </p>
      <p id="delete-category-note" className={styles.questionNote}>
        {node.count > 0
          ? `${node.count} ${node.count === 1 ? "recipe" : "recipes"} will no longer be filed there; the recipes themselves stay.`
          : "No recipes are filed there."}
      </p>
      <span className={styles.buttons}>
        <button type="button" className={styles.deleteButton} onClick={onDelete}>
          Delete
        </button>
        <button type="button" className={styles.plainButton} onClick={onCancel}>
          Cancel
        </button>
      </span>
    </div>,
    document.body,
  );
}
