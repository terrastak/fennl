import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { moveFocus, useInWindow } from "../menuKeys";
import menuStyles from "../columnMenus.module.css";
import styles from "./listEditor.module.css";

// The box's own tools for words (U49, owner's choices 2026-12-07): a small toolbar over selected
// words with Heading and Link to a recipe, and the same in a right-click menu.

/** ⌘ on a Mac, Ctrl elsewhere, as the keys are written beside a tool. */
const MOD =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

/**
 * Over the selected words (under them on a phone, clear of its own Copy bubble): Heading for the
 * line, shown on the line while the pointer is on it, and Link to a recipe for the words.
 */
export function SelectionToolbar({
  top,
  left,
  below,
  heading,
  canLink,
  onHeading,
  onPreview,
  onLink,
}: {
  top: number;
  left: number;
  /** Under the words (a phone or tablet), rather than over them. */
  below: boolean;
  /** The line is a heading now (Heading shows pressed). */
  heading: boolean;
  /** Only words on one line that isn't a heading can be linked. */
  canLink: boolean;
  onHeading: () => void;
  /** The pointer is on Heading (true) or has left it. */
  onPreview: (on: boolean) => void;
  onLink: () => void;
}) {
  // Pressing a tool never takes the cursor out of the words.
  const hold = (event: { preventDefault: () => void }) => event.preventDefault();
  // Kept inside the window: moved left from its words when it would cross the right edge.
  const bar = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // Where it would be with no shift.
    const right = r.right + shift;
    const over = right - (document.documentElement.clientWidth - 8);
    setShift(Math.max(0, Math.min(over, r.left + shift - 8)));
  }, [left, top, shift]);
  return (
    <div
      ref={bar}
      className={styles.selectionTools}
      style={{ top, left: left - shift }}
      data-below={below ? "" : undefined}
      role="toolbar"
      aria-label="Selected words"
      data-testid="selection-tools"
      onMouseDown={hold}
      onPointerDown={hold}
    >
      <button
        type="button"
        className={styles.selectionTool}
        aria-pressed={heading}
        aria-keyshortcuts="Control+B Meta+B"
        tabIndex={-1}
        onClick={onHeading}
        onPointerEnter={() => onPreview(true)}
        onPointerLeave={() => onPreview(false)}
      >
        Heading {below ? null : <span className={styles.toolKey}>{MOD}B</span>}
      </button>
      <span className={styles.toolRule} aria-hidden="true" />
      <button
        type="button"
        className={styles.selectionTool}
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        tabIndex={-1}
        disabled={!canLink}
        onClick={onLink}
      >
        Link to a recipe {below ? null : <span className={styles.toolKey}>{MOD}K</span>}
      </button>
    </div>
  );
}

export interface BoxMenuItem {
  words: ReactNode;
  /** Its key with ⌘ (Ctrl elsewhere), written beside it: "B". */
  keys?: string;
  run: () => void;
  disabled?: boolean;
}

/** The right-click menu in the words: groups of items, a line between groups. */
export function BoxMenu({
  x,
  y,
  groups,
  onClose,
}: {
  x: number;
  y: number;
  groups: BoxMenuItem[][];
  /** Closed; `refocus` when by the keyboard, so the words get the focus back. */
  onClose: (refocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const at = useInWindow(menu, x, y);

  useEffect(() => {
    menu.current?.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled=true])")?.focus();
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

  return createPortal(
    <div
      ref={menu}
      role="menu"
      aria-label="Words"
      className={menuStyles.menu}
      style={{ left: at.left, top: at.top }}
      data-popup-open=""
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {groups
        .filter((group) => group.length > 0)
        .map((group, g) => (
          <div key={g} role="none">
            {g > 0 ? <hr className={menuStyles.rule} /> : null}
            {group.map((item, i) => (
              <button
                key={i}
                type="button"
                role="menuitem"
                className={menuStyles.item}
                tabIndex={-1}
                aria-disabled={item.disabled || undefined}
                onClick={() => {
                  if (item.disabled) return;
                  // Back to the words first: what the item does happens there (a finder it
                  // opens takes the focus itself).
                  onClose(true);
                  item.run();
                }}
              >
                <span className={menuStyles.itemWords}>{item.words}</span>
                {item.keys ? (
                  <span className={styles.menuKey}>
                    {MOD}
                    {item.keys}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        ))}
    </div>,
    document.body,
  );
}
