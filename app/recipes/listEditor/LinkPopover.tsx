import { forwardRef, useId, useState } from "react";
import { LINK_PATH, rankRecipes, type LinkRecipe } from "./linkFinder";
import styles from "./listEditor.module.css";

/**
 * What a line's link mark opens (U28, owner's choice 2026-11-29): which recipe the line links
 * to, with Open, Change… and Unlink; or the finder for linking a recipe to the line. Floats over
 * the words like the "?" note, so nothing moves; ✕, Escape or a tap elsewhere closes it.
 */

export type LinkPopoverMode = "menu" | "find";

interface Props {
  mode: LinkPopoverMode;
  /** The line's words, for the finder's ranking and label. */
  lineText: string;
  /** The recipe the line links to now, if any. */
  linked: LinkRecipe | null;
  /** Whether the line links to a recipe that's in Trash or gone. */
  linkGone: boolean;
  recipes: readonly LinkRecipe[];
  canLinkTo: (id: string) => boolean;
  top: number;
  left: number;
  onClose: () => void;
  onOpen?: (() => void) | undefined;
  onChange: () => void;
  onUnlink: () => void;
  onPick: (id: string) => void;
}

function Close({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
      ✕
    </button>
  );
}

function LinkIcon() {
  return (
    <svg viewBox="0 0 16 16" className={styles.linkIcon} aria-hidden="true">
      <path d={LINK_PATH} />
    </svg>
  );
}

export const LinkPopover = forwardRef<HTMLDivElement, Props>(function LinkPopover(
  {
    mode,
    lineText,
    linked,
    linkGone,
    recipes,
    canLinkTo,
    top,
    left,
    onClose,
    onOpen,
    onChange,
    onUnlink,
    onPick,
  },
  ref,
) {
  const id = useId();
  const [query, setQuery] = useState("");
  if (mode === "menu") {
    return (
      <div
        ref={ref}
        className={`${styles.popover} ${styles.linkPop}`}
        style={{ top, left }}
        role="dialog"
        aria-label="Linked recipe"
        data-testid="link-menu"
        // Takes the focus when opened by a tap, so no button looks chosen; Tab reaches Open.
        tabIndex={-1}
      >
        <LinkIcon />
        <div className={styles.linkBody}>
          <p className={styles.linkSays}>
            {linked ? (
              <>
                Links to <strong>{linked.title}</strong>
              </>
            ) : linkGone ? (
              "The linked recipe is in Trash or gone."
            ) : null}
          </p>
          <div className={styles.linkActions}>
            {linked && onOpen ? (
              <button type="button" className={styles.popButton} onClick={onOpen}>
                Open
              </button>
            ) : null}
            <button type="button" className={styles.popButton} onClick={onChange}>
              Change…
            </button>
            <button type="button" className={styles.popButton} onClick={onUnlink}>
              Unlink
            </button>
          </div>
        </div>
        <Close onClose={onClose} />
      </div>
    );
  }
  const found = rankRecipes(recipes, lineText, query, canLinkTo);
  const q = query.trim();
  // A recipe by that name that would go round in a circle: said, rather than "no recipe".
  const looping =
    q && found.length === 0 ? rankRecipes(recipes, lineText, query, () => true)[0] : undefined;
  return (
    <div
      ref={ref}
      className={`${styles.popover} ${styles.linkPop}`}
      style={{ top, left }}
      role="dialog"
      aria-label="Link a recipe"
      data-testid="link-finder"
    >
      <LinkIcon />
      <div className={styles.linkBody}>
        <label htmlFor={`${id}-find`} className={styles.findLabel}>
          Find a recipe to link to <span className={styles.findLine}>“{lineText}”</span>
        </label>
        <input
          id={`${id}-find`}
          className={styles.findInput}
          type="search"
          autoComplete="off"
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
        {found.length > 0 ? (
          <ul className={styles.found} aria-label="Recipes to link">
            {found.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className={styles.foundButton}
                  aria-current={linked?.id === r.id ? "true" : undefined}
                  onClick={() => onPick(r.id)}
                >
                  {r.title}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.findNone} role="status">
            {looping
              ? `${looping.title} already uses this recipe, so it can’t be linked here.`
              : q
                ? "No recipe by that name."
                : "Type part of a recipe’s name."}
          </p>
        )}
      </div>
      <Close onClose={onClose} />
    </div>
  );
});
