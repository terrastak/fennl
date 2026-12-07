import { forwardRef, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CardFace, StillCard, type CardRecipe } from "../CardFace";
import { LINK_PATH, allRecipes, matchName, rankRecipes } from "./linkFinder";
import styles from "./listEditor.module.css";

/**
 * What a line's link mark opens (U28, owner's choice 2026-11-29): which recipe the line links
 * to, with Open, Change… and Unlink; or the finder for linking a recipe to the line. Floats over
 * the words like the "?" note, so nothing moves; ✕, Escape or a tap elsewhere closes it. The
 * recipe shows as the recipe list's card, and the finder's matches as smaller ones (owner's
 * request 2026-11-29), so a recipe can be told from another of the same name.
 *
 * In Fennl's look (U28 part 2, the owner's request 2026-11-29): the panel is Fennl's menu panel and
 * Open, Change…, Unlink, Show all and Show more are plain words to click, as elsewhere in Fennl.
 * The finder starts with the recipes the line's words suggest; Show all lists every recipe that
 * can be linked, A to Z, a page at a time, for when it isn't clear what to search for.
 */

/** How many recipes Show all lists at a time (Show more adds as many again). */
export const PAGE = 50;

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
  canLinkTo: (id: string) => boolean;
  top: number;
  left: number;
  onClose: () => void;
  onOpen?: (() => void) | undefined;
  onChange: () => void;
  onUnlink: () => void;
  onPick: (id: string) => void;
  /** Its matches changed (Show all, Show more, a search): placed again, to stay on the screen. */
  onResize?: (() => void) | undefined;
  /**
   * Shown while the cursor is on linked words (U49): pressing it never takes the cursor out of
   * them.
   */
  keepFocus?: boolean | undefined;
}

/** How many suggestions the finder starts with (U49, owner's choice 2026-12-07). */
export const SUGGESTED = 3;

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
    onResize,
    keepFocus = false,
  },
  ref,
) {
  const id = useId();
  const [query, setQuery] = useState("");
  // Every recipe the line can link to, A to Z (Show all), and those the search narrows them to.
  const linkable = useMemo(
    () => (mode === "find" ? allRecipes(recipes, "", canLinkTo) : []),
    [mode, recipes, canLinkTo],
  );
  // The line's own suggestions first; all of them straight away when its words match none
  // (worked out again as the recipes arrive, until Show all is pressed).
  const noSuggestions = useMemo(
    () => mode === "find" && rankRecipes(recipes, lineText, "", canLinkTo).length === 0,
    [mode, recipes, lineText, canLinkTo],
  );
  const [showAll, setAll] = useState(false);
  const all = showAll || noSuggestions;
  const [shown, setShown] = useState(PAGE);
  const list = useRef<HTMLUListElement>(null);
  // Where the focus goes once the list has changed (Show all, Show more).
  const focusAt = useRef<number | null>(null);
  // A new search or page changes the matches, so the finder's height (placed by its line as it
  // opens: ListEditor does that).
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (opened.current) onResize?.();
    opened.current = true;
    const at = focusAt.current;
    focusAt.current = null;
    if (at !== null) list.current?.querySelectorAll<HTMLElement>("button")[at]?.focus();
  }, [query, all, shown, onResize]);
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
        onMouseDown={keepFocus ? (event) => event.preventDefault() : undefined}
      >
        <LinkIcon />
        <p className={styles.linkSays}>
          {linked ? "Links to" : linkGone ? "The linked recipe is in Trash or gone." : null}
        </p>
        {linked ? (
          <div className={styles.linkWide}>
            <StillCard recipe={linked} titleId={`${id}-linked`} />
          </div>
        ) : null}
        <div className={`${styles.linkActions} ${styles.linkWide}`}>
          {linked && onOpen ? (
            <button
              type="button"
              className={`${styles.popButton} ${styles.popMain}`}
              onClick={onOpen}
            >
              Open
            </button>
          ) : null}
          <button type="button" className={styles.popButton} onClick={onChange}>
            Change
          </button>
          <button type="button" className={styles.popButton} onClick={onUnlink}>
            Remove link
          </button>
        </div>
        {/* Last, so Tab (and the keyboard's opening) reaches Open first; shown at the top right. */}
        <Close onClose={onClose} />
      </div>
    );
  }
  const q = query.trim();
  const narrowed = all ? (q ? allRecipes(recipes, q, canLinkTo) : linkable) : [];
  const found = all
    ? narrowed.slice(0, shown)
    : rankRecipes(recipes, lineText, query, canLinkTo, q ? 6 : SUGGESTED);
  // A recipe by that name that would go round in a circle: said, rather than "no recipe".
  const looping =
    q && found.length === 0 ? rankRecipes(recipes, lineText, query, () => true)[0] : undefined;
  const plural = (n: number) => (n === 1 ? "recipe" : "recipes");
  const count = !all
    ? null
    : q
      ? `${narrowed.length} ${plural(narrowed.length)} with “${q}”`
      : narrowed.length === 1
        ? "1 recipe"
        : `All ${narrowed.length} recipes`;
  return (
    <div
      ref={ref}
      className={`${styles.popover} ${styles.linkPop}`}
      style={{ top, left }}
      role="dialog"
      aria-label="Link a recipe"
      data-testid="link-finder"
    >
      <label htmlFor={`${id}-find`} className="visually-hidden">
        Find a recipe to link to “{lineText}”
      </label>
      <div className={styles.linkWide}>
        <input
          id={`${id}-find`}
          className={styles.findInput}
          type="search"
          autoComplete="off"
          value={query}
          placeholder="Search your recipes"
          autoFocus
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(PAGE);
          }}
        />
        {/* Always on the page, so what it says is read out as it changes. */}
        <p
          className={styles.findStatus}
          role="status"
          data-none={found.length === 0 || undefined}
          data-quiet={(found.length > 0 && !all) || undefined}
        >
          {found.length > 0
            ? (count ?? `${found.length} suggested`)
            : looping
              ? `${looping.title} already uses this recipe, so it can’t be linked here.`
              : q
                ? "No recipe by that name."
                : all
                  ? "No other recipes to link to yet."
                  : "Type part of a recipe’s name."}
        </p>
        {found.length > 0 ? (
          <ul ref={list} className={styles.found} aria-label="Recipes to link" data-link-matches="">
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
                  <CardFace recipe={r} titleId={`${id}-match-${r.id}`} look="row" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {!all && linkable.length > found.length ? (
          <button
            type="button"
            className={`${styles.popButton} ${styles.popMain} ${styles.findMore}`}
            onClick={() => {
              focusAt.current = 0;
              setAll(true);
              setShown(PAGE);
            }}
          >
            Show all recipes
          </button>
        ) : all && narrowed.length > found.length ? (
          <button
            type="button"
            className={`${styles.popButton} ${styles.popMain} ${styles.findMore}`}
            onClick={() => {
              focusAt.current = shown;
              setShown(shown + PAGE);
            }}
          >
            Show more
          </button>
        ) : null}
      </div>
      <Close onClose={onClose} />
    </div>
  );
});
