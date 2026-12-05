import { useRef, type PointerEvent } from "react";
import { LETTERS } from "../../shared/titleOrder";
import styles from "./listRows.module.css";

// The letters down the recipe list's side in A to Z order (U43, owner's choices 2026-12-05): at
// the far left on a larger screen, down the right edge on a phone. A letter jumps the list to its
// first recipe; the letter of the recipes at the top is marked as the list scrolls; letters with
// no recipes are faded and do nothing; "#" (numbers and other alphabets) comes last. On a touch
// screen a finger can slide along them, as in the phone's Contacts.

export function ListLetters({
  have,
  current,
  onJump,
}: {
  /** The letters with recipes. */
  have: ReadonlySet<string>;
  /** The letter of the recipes at the top of the window. */
  current: string | null;
  onJump: (letter: string) => void;
}) {
  const sliding = useRef<string | null>(null);
  const letterAt = (event: PointerEvent) => {
    const el = document.elementFromPoint(event.clientX, event.clientY);
    const button = el instanceof Element ? el.closest<HTMLButtonElement>("button[data-l]") : null;
    return button && !button.disabled ? (button.dataset.l ?? null) : null;
  };
  return (
    <nav className={styles.rail} aria-label="Jump to a letter">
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
