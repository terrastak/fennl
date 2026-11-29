import { forwardRef, useId, useLayoutEffect, useState } from "react";
import { CardFace, StillCard, type CardRecipe } from "../CardFace";
import { LINK_PATH, matchName, rankRecipes } from "./linkFinder";
import styles from "./listEditor.module.css";

/**
 * What a line's link mark opens (U28, owner's choice 2026-11-29): which recipe the line links
 * to, with Open, Change… and Unlink; or the finder for linking a recipe to the line. Floats over
 * the words like the "?" note, so nothing moves; ✕, Escape or a tap elsewhere closes it. The
 * recipe shows as the recipe list's card, and the finder's matches as smaller ones (owner's
 * request 2026-11-29), so a recipe can be told from another of the same name.
 */

export type LinkPopoverMode = "menu" | "find";

interface Props {
  mode: LinkPopoverMode;
  /** The line's words, for the finder's ranking and label. */
  lineText: string;
  /** The recipe the line links to now, if any. */
  linked: CardRecipe | null;
  /** Whether the line links to a recipe that's in Trash or gone. */
  linkGone: boolean;
  recipes: readonly CardRecipe[];
  /** Where a cover's picture is, on a page with no sign-in (CardFace). */
  coverSrc?: ((hash: string) => string) | undefined;
  canLinkTo: (id: string) => boolean;
  top: number;
  left: number;
  onClose: () => void;
  onOpen?: (() => void) | undefined;
  onChange: () => void;
  onUnlink: () => void;
  onPick: (id: string) => void;
  /** Its size changed (the finder's matches): placed again, to stay on the screen. */
  onResize?: (() => void) | undefined;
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
    coverSrc,
    canLinkTo,
    top,
    left,
    onClose,
    onOpen,
    onChange,
    onUnlink,
    onPick,
    onResize,
  },
  ref,
) {
  const id = useId();
  const [query, setQuery] = useState("");
  // A new search changes the matches, so the finder's height.
  useLayoutEffect(() => {
    onResize?.();
  }, [query, onResize]);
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
        <p className={styles.linkSays}>
          {linked ? "Links to" : linkGone ? "The linked recipe is in Trash or gone." : null}
        </p>
        {linked ? (
          <div className={styles.linkWide}>
            <StillCard recipe={linked} titleId={`${id}-linked`} coverSrc={coverSrc} />
          </div>
        ) : null}
        <div className={`${styles.linkActions} ${styles.linkWide}`}>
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
        {/* Last, so Tab (and the keyboard's opening) reaches Open first; shown at the top right. */}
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
      <label htmlFor={`${id}-find`} className={styles.findLabel}>
        Find a recipe to link to <span className={styles.findLine}>“{lineText}”</span>
      </label>
      <div className={styles.linkWide}>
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
          <ul className={styles.found} aria-label="Recipes to link" data-link-matches="">
            {found.map((r) => (
              <li key={r.id}>
                {/* The match as a small card: its name read out with what tells it from another
                    of the same name (who added it, stars, time, categories). */}
                <button
                  type="button"
                  className={styles.foundButton}
                  aria-label={matchName(r)}
                  aria-current={linked?.id === r.id ? "true" : undefined}
                  onClick={() => onPick(r.id)}
                >
                  <CardFace
                    recipe={r}
                    titleId={`${id}-match-${r.id}`}
                    look="row"
                    coverSrc={coverSrc}
                  />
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
