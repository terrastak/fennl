import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "../router";
import { recipesText } from "./library";
import listStyles from "./list.module.css";

// The recipe list's ⋯ (U13, owner's choices 2026-11-04): the things used less often than adding
// a recipe or searching, out of the way until wanted. Choosing one closes it; so do Escape and a
// tap anywhere else. U21 (owner's choices 2026-11-06): headed "These N recipes", it holds what
// acts on the recipes shown (Surprise me), then Find duplicates; Print these left it (owner's
// choice 2026-12-06: only recipes ticked in Select are printed from the list, with Select's Print);
// Select moved to the list's bar beside Filters (U31, owner's choice 2026-12-01). Categories went (the left panel's Edit opens them), and Trash moved to the left
// panel; a phone, with no left panel, keeps Trash here, and Drafts with its count while there is
// one (U27 part 3).

export function ListMenu({
  onSurprise,
  canSurprise,
  shown,
  trash,
  drafts = 0,
  onColumns,
}: {
  onSurprise: () => void;
  canSurprise: boolean;
  /** How many recipes the list shows; null while it's still searching. */
  shown: number | null;
  /** Whether Trash is here too (a phone's; a computer has it in the left panel). */
  trash: boolean;
  /** How many drafts the person has: shown with Trash (a phone's) while there is one. */
  drafts?: number;
  /** The list's columns (U43 part 2): offered while the list shows rows on a larger screen. */
  onColumns?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    // Marked while open, so typing on the list doesn't start a search behind it.
    <div ref={wrap} className={listStyles.menuWrap} data-popup-open={open || undefined}>
      <button
        ref={button}
        type="button"
        className={listStyles.iconButton}
        aria-label="More actions"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {open ? (
        <div id={menuId} className={listStyles.menu}>
          <p className={listStyles.menuHeading}>
            {shown === null
              ? "These recipes"
              : shown === 1
                ? "This 1 recipe"
                : `These ${recipesText(shown)}`}
          </p>
          <ul className={listStyles.menuList} aria-label="More actions">
            <li>
              <button
                type="button"
                className={listStyles.menuItem}
                disabled={!canSurprise}
                onClick={choose(onSurprise)}
              >
                {SHUFFLE_ICON}
                Surprise me
              </button>
            </li>
            {onColumns ? (
              <li className={listStyles.menuSeparator}>
                <button type="button" className={listStyles.menuItem} onClick={choose(onColumns)}>
                  {COLUMNS_ICON}
                  Columns…
                </button>
              </li>
            ) : null}
            <li className={listStyles.menuSeparator}>
              <Link href="/duplicates" className={listStyles.menuItem}>
                {DUPLICATES_ICON}
                Find duplicates
              </Link>
            </li>
            {trash && drafts > 0 ? (
              <li>
                <Link href="/drafts" className={listStyles.menuItem}>
                  {DRAFTS_ICON}
                  Drafts
                  <span className={listStyles.menuSide}>{drafts}</span>
                </Link>
              </li>
            ) : null}
            {trash ? (
              <li>
                <Link href="/trash" className={listStyles.menuItem}>
                  {TRASH_ICON}
                  Trash
                </Link>
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function MenuIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      className={listStyles.menuIcon}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const SHUFFLE_ICON = (
  <MenuIcon>
    <path d="M16 4h4v4M4 20 20 4M20 16v4h-4M15 15l5 5M4 4l5 5" />
  </MenuIcon>
);

const DUPLICATES_ICON = (
  <MenuIcon>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </MenuIcon>
);

const COLUMNS_ICON = (
  <MenuIcon>
    <rect x="3.5" y="5" width="17" height="14" rx="2" />
    <path d="M9.5 5v14M15 5v14" />
  </MenuIcon>
);

const TRASH_ICON = (
  <MenuIcon>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </MenuIcon>
);

const DRAFTS_ICON = (
  <MenuIcon>
    <path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />
  </MenuIcon>
);
