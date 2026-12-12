import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { LETTERS } from "../../shared/titleOrder";
import styles from "./listRows.module.css";

// The letters down the recipe list's side in A to Z order (U43, owner's choices 2026-12-05): at
// the far left on a larger screen, down the right edge on a phone. A letter jumps the list to its
// first recipe; the letter of the recipes at the top is marked as the list scrolls; letters with
// no recipes are faded and do nothing; "#" (numbers and other alphabets) comes last. On a touch
// screen a finger can slide along them, as in the phone's Contacts.
// On a phone they're fixed down the screen's right edge, in the page's margin, between the top
// bar and the tab bar, all always in view, as in the phone's Contacts (owner's request 2026-12-12:
// they moved as the list scrolled, and "when they first appear I can only see to the letter T").
// On a larger screen they stay where they first show as the list scrolls (owner's request
// 2026-12-06: "keep the vertical alphabet on the left side of the screen stationary"): held at the
// height the list starts at, and small enough to fit the window below it with room for what
// follows the list, so they never move, even at the list's end.

/** Room kept below the letters, in px. */
const LETTERS_GAP = 8;

export function ListLetters({
  have,
  current,
  onJump,
  pinned = false,
}: {
  /** The letters with recipes. */
  have: ReadonlySet<string>;
  /** The letter of the recipes at the top of the window. */
  current: string | null;
  onJump: (letter: string) => void;
  /** Held still where they first show (a larger screen). */
  pinned?: boolean;
}) {
  const sliding = useRef<string | null>(null);
  const nav = useRef<HTMLElement>(null);
  // Where they're held, and each letter's height, measured before the browser paints.
  const [place, setPlace] = useState<{ top: number; letter: number } | null>(null);
  useLayoutEffect(() => {
    const list = nav.current?.parentElement;
    if (!pinned || !list) return;
    const measure = () => {
      const box = list.getBoundingClientRect();
      const top = Math.round(box.top + window.scrollY);
      const below = Math.max(
        0,
        document.documentElement.scrollHeight - Math.round(box.bottom + window.scrollY),
      );
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const room = (window.innerHeight - top - below - LETTERS_GAP) / LETTERS.length;
      const letter = Math.floor(Math.max(0.75 * rem, Math.min(1.25 * rem, room)) * 4) / 4;
      setPlace((was) => (was?.top === top && was.letter === letter ? was : { top, letter }));
    };
    measure();
    // What's above the list can change (filters opening), and the list grows as it's scrolled.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(document.body);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [pinned]);
  const letterAt = (event: PointerEvent) => {
    const el = document.elementFromPoint(event.clientX, event.clientY);
    const button = el instanceof Element ? el.closest<HTMLButtonElement>("button[data-l]") : null;
    return button && !button.disabled ? (button.dataset.l ?? null) : null;
  };
  return (
    <nav
      ref={nav}
      className={styles.rail}
      aria-label="Jump to a letter"
      data-pinned={pinned && place ? "" : undefined}
      style={
        pinned && place
          ? ({ top: place.top, "--rail-letter": `${place.letter}px` } as CSSProperties)
          : undefined
      }
    >
      <ul
        className={styles.railList}
        onPointerDown={(event) => {
          if (event.pointerType === "mouse") return;
          sliding.current = letterAt(event);
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // The moves still come while the finger is over the letters.
          }
        }}
        onPointerMove={(event) => {
          if (event.pointerType === "mouse" || sliding.current === null) return;
          const letter = letterAt(event);
          if (letter && letter !== sliding.current) {
            sliding.current = letter;
            onJump(letter);
          }
        }}
        onPointerUp={() => {
          sliding.current = null;
        }}
        onPointerCancel={() => {
          sliding.current = null;
        }}
      >
        {LETTERS.map((letter) => (
          <li key={letter}>
            <button
              type="button"
              className={styles.railLetter}
              data-l={letter}
              disabled={!have.has(letter)}
              aria-current={letter === current ? "true" : undefined}
              aria-label={letter === "#" ? "Numbers and other letters" : letter}
              onClick={() => onJump(letter)}
            >
              {letter}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Cards or the list (U43): two small icons at the end of the list's bar, the one in use raised. */
export function ViewSwitch({
  view,
  onChange,
}: {
  view: "cards" | "list";
  onChange: (view: "cards" | "list") => void;
}) {
  return (
    <span className={styles.switch} role="group" aria-label="Show recipes as">
      <button
        type="button"
        className={styles.switchButton}
        aria-pressed={view === "cards"}
        aria-label="Cards"
        title="Cards"
        onClick={() => onChange("cards")}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <rect x="4" y="4" width="7" height="7" rx="1.5" />
          <rect x="13" y="4" width="7" height="7" rx="1.5" />
          <rect x="4" y="13" width="7" height="7" rx="1.5" />
          <rect x="13" y="13" width="7" height="7" rx="1.5" />
        </svg>
      </button>
      <button
        type="button"
        className={styles.switchButton}
        aria-pressed={view === "list"}
        aria-label="List"
        title="List"
        onClick={() => onChange("list")}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <rect x="3.5" y="5" width="4" height="4" rx="1" />
          <rect x="3.5" y="15" width="4" height="4" rx="1" />
          <path d="M11 7h9.5M11 17h9.5" />
        </svg>
      </button>
    </span>
  );
}
