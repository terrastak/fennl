import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { ListKind } from "../../../shared/recipeLines";
import {
  fromCaller,
  handSet,
  linksNow,
  listEditorExtensions,
  replaceChoices,
  replaceLinks,
  sameChoices,
  setAttributes,
  setEditable,
  type CursorState,
  type ListEditorEvents,
} from "./extensions";
import { gapNotes, type GapNote } from "./gapNotes";
import { callerChange, lineInfo } from "./lineLooks";
import styles from "./listEditor.module.css";

/**
 * The Ingredients or Directions box (U28, owner's choices 2026-11-29): one CodeMirror editor,
 * the words as plain text with Fennl's looks drawn over them (see extensions.ts). Controlled:
 * `value` is the text; typing calls `onChange`; Undo and Redo call the caller, who hands back
 * the text to show. The Heading button lives with the caller and calls `toggleHeading()`.
 *
 * The caller always takes the text `onChange` hands it (as its new `value`); to stop changes,
 * it sets `editable` to false, which the box shows at once.
 */

export interface ListEditorHandle {
  /** The Heading button: the cursor's line becomes a heading, or plain for good. */
  toggleHeading(): void;
  focus(): void;
}

export interface ListEditorProps {
  value: string;
  kind: ListKind;
  /** What screen readers call the box. */
  label: string;
  describedBy?: string;
  /** False while editing is paused: the words show but can't be changed. */
  editable?: boolean;
  /** `apart`: a paste, drop, cut or moved line, which is an undo step of its own. */
  onChange(text: string, apart: boolean): void;
  onUndo(): void;
  onRedo(): void;
  /** Heading choices made with the button, by typed line (from 0), as the caller keeps them. */
  headingChoices?: ReadonlyMap<number, boolean>;
  onHeadingChange?(line: number, heading: boolean): void;
  /** Typed lines (from 0) linked to a recipe: the link mark in the margin. */
  links?: readonly number[];
  /** Where the cursor is (for the Heading button's state). */
  onCursor?(cursor: CursorState): void;
}

const NO_CHOICES: ReadonlyMap<number, boolean> = new Map();
const NO_LINKS: readonly number[] = [];
const QUIET: ListEditorEvents = {
  change: () => {},
  undo: () => {},
  redo: () => {},
  heading: () => {},
  cursor: () => {},
  question: () => {},
  moved: () => {},
};

/** How far the phone's keyboard covers the bottom of the window (0 with none). */
function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return;
    const measure = () => setInset(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    measure();
    vv.addEventListener("resize", measure);
    vv.addEventListener("scroll", measure);
    return () => {
      vv.removeEventListener("resize", measure);
      vv.removeEventListener("scroll", measure);
    };
  }, [active]);
  return active ? inset : 0;
}

/** A wording in quotes never breaks between its number and the word after it ("1 Tbsp"). */
const keepTogether = (text: string) =>
  text.replace(/“[^”]*”/gu, (quoted) => quoted.replace(/(\d)\s+(?=\p{L})/gu, "$1\u00a0"));

function Note({ notes, id }: { notes: readonly GapNote[]; id?: string }) {
  return (
    <div className={styles.noteWords} id={id}>
      {notes.map((n, i) => (
        <p key={i}>
          <strong>{keepTogether(n.title)}</strong> {keepTogether(n.body)}
        </p>
      ))}
    </div>
  );
}

export const ListEditor = forwardRef<ListEditorHandle, ListEditorProps>(function ListEditor(
  {
    value,
    kind,
    label,
    describedBy,
    editable = true,
    onChange,
    onUndo,
    onRedo,
    headingChoices = NO_CHOICES,
    onHeadingChange,
    links = NO_LINKS,
    onCursor,
  },
  ref,
) {
  const wrap = useRef<HTMLDivElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const toggle = useRef<((view: EditorView) => boolean) | null>(null);
  const [cursor, setCursor] = useState<CursorState | null>(null);
  const [open, setOpen] = useState<{
    line: number;
    notes: GapNote[];
    top: number;
    left: number;
    button: HTMLElement;
  } | null>(null);
  const popover = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [coarse, setCoarse] = useState(false);
  const [moved, setMoved] = useState("");
  const movedFrame = useRef(0);

  // The latest callbacks, read by the editor when something happens.
  const events = useRef<ListEditorEvents>(QUIET);
  const latest: ListEditorEvents = {
    change: onChange,
    undo: onUndo,
    redo: onRedo,
    heading: (line, heading) => onHeadingChange?.(line, heading),
    cursor: (c) => {
      setCursor(c);
      onCursor?.(c);
    },
    question: (line, button) => {
      const v = view.current;
      const box = wrap.current;
      if (!v || !box || line + 1 > v.state.doc.lines) return;
      const text = v.state.doc.line(line + 1).text;
      const gaps = gapsOf(v, line, kind);
      if (gaps.length === 0) return;
      const r = button.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      setOpen({
        line,
        notes: gapNotes(text, gaps, kind === "directions" ? "step" : "ingredient"),
        top: r.bottom - b.top + 6,
        left: Math.max(0, Math.min(r.left - b.left - 16, b.width - 320)),
        button,
      });
    },
    // Emptied first, so a second move the same way is read out again.
    moved: (up) => {
      setMoved("");
      cancelAnimationFrame(movedFrame.current);
      movedFrame.current = requestAnimationFrame(() => setMoved(up ? "Moved up" : "Moved down"));
    },
  };
  // Before the editor is made (effects run in order), and after every render.
  useLayoutEffect(() => {
    events.current = latest;
  });

  // What the editor starts from when it's made; kept in step afterwards by the effects below.
  const props = useRef({ value, label, describedBy, editable, headingChoices, links });
  useLayoutEffect(() => {
    props.current = { value, label, describedBy, editable, headingChoices, links };
  });

  // One editor for the box's life (a new one only for the other list).
  useLayoutEffect(() => {
    if (!mount.current) return;
    const start = props.current;
    const setup = listEditorExtensions({
      kind,
      label: start.label,
      describedBy: start.describedBy,
      editable: start.editable,
      events,
    });
    toggle.current = setup.toggleHeading;
    const v = new EditorView({
      parent: mount.current,
      state: EditorState.create({
        doc: start.value.replace(/\r\n?/g, "\n"),
        extensions: setup.extensions,
      }),
    });
    v.dispatch({
      effects: [replaceChoices(handSet(v.state, start.headingChoices)), replaceLinks(start.links)],
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
  }, [kind]);

  // A new label or description (a problem shown under the box) changes the box in place, so the
  // cursor and the phone's keyboard stay.
  useLayoutEffect(() => {
    view.current?.dispatch({ effects: setAttributes(label, describedBy) });
  }, [label, describedBy]);

  useLayoutEffect(() => {
    view.current?.dispatch({ effects: setEditable(editable) });
  }, [editable]);

  // The caller's text (Undo, Redo, Start again): only the part that changed is replaced, as one
  // change that isn't handed back as typing; the cursor goes to its end.
  useLayoutEffect(() => {
    const v = view.current;
    if (!v) return;
    const change = callerChange(v.state.doc.toString(), value);
    if (!change) return;
    const end = change.from + change.insert.length;
    v.dispatch({
      changes: change,
      selection: v.hasFocus ? EditorSelection.cursor(end) : undefined,
      annotations: fromCaller.of(true),
      scrollIntoView: v.hasFocus,
    });
  }, [value]);

  useLayoutEffect(() => {
    const v = view.current;
    if (!v || sameChoices(v.state, headingChoices)) return;
    v.dispatch({ effects: replaceChoices(handSet(v.state, headingChoices)) });
  }, [headingChoices, value]);

  useLayoutEffect(() => {
    const v = view.current;
    if (!v) return;
    const now = linksNow(v.state);
    if (now.length === links.length && now.every((n, i) => n === links[i])) return;
    v.dispatch({ effects: replaceLinks(links) });
  }, [links]);

  useImperativeHandle(ref, () => ({
    toggleHeading: () => {
      const v = view.current;
      if (v && toggle.current) toggle.current(v);
    },
    focus: () => view.current?.focus(),
  }));

  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)");
    const set = () => setCoarse(query.matches);
    set();
    query.addEventListener("change", set);
    return () => query.removeEventListener("change", set);
  }, []);

  // The note closes with ✕, Escape or a tap anywhere else, and when its line changes.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const inside = popover.current?.contains(document.activeElement);
      setOpen(null);
      if (inside && open.button.isConnected) open.button.focus();
    };
    const tap = (e: PointerEvent) => {
      const t = e.target as Node;
      if (popover.current?.contains(t) || open.button.contains(t)) return;
      setOpen(null);
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", tap);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", tap);
    };
  }, [open]);
  useEffect(() => {
    const v = view.current;
    if (open && v && gapsOf(v, open.line, kind).length === 0) setOpen(null);
  }, [value, open, kind]);
  // The open note's "?" is ringed, and says its note is open.
  useEffect(() => {
    if (!open) return;
    const button = open.button;
    button.classList.add("cm-le-q-open");
    button.setAttribute("aria-expanded", "true");
    return () => {
      button.classList.remove("cm-le-q-open");
      button.removeAttribute("aria-expanded");
    };
  }, [open]);
  useEffect(() => () => cancelAnimationFrame(movedFrame.current), []);
  // Opened while the box wasn't being typed in: the note takes the focus, so ✕ is reachable.
  const focusNote = useRef(false);
  useEffect(() => {
    if (open && focusNote.current) closeButton.current?.focus();
  }, [open]);

  const note = cursor?.note
    ? gapNotes(
        cursor.note.text,
        cursor.note.info.gaps,
        kind === "directions" ? "step" : "ingredient",
      )
    : null;
  const inset = useKeyboardInset(coarse && Boolean(cursor?.focused));
  const noteStyle: CSSProperties | undefined =
    coarse && cursor?.focused && note ? { bottom: `${inset}px` } : undefined;

  return (
    <div className={styles.wrap} ref={wrap} data-list={kind}>
      <div
        className={styles.box}
        ref={mount}
        onPointerDownCapture={() => {
          focusNote.current = !view.current?.hasFocus;
        }}
      />
      {open ? (
        <div
          ref={popover}
          className={styles.popover}
          style={{ top: open.top, left: open.left }}
          role="dialog"
          aria-label="What Fennl couldn't read"
          aria-describedby={`${kind}-gap-note`}
          // A tap where another line's "?" is, under the note, opens that one's note instead.
          onPointerDown={(e) => {
            if (closeButton.current?.contains(e.target as Node)) return;
            const other = document
              .elementsFromPoint(e.clientX, e.clientY)
              .find(
                (el): el is HTMLElement =>
                  el instanceof HTMLElement &&
                  el.classList.contains("cm-le-q") &&
                  el !== open.button,
              );
            if (!other) return;
            e.preventDefault();
            other.click();
          }}
        >
          <span className={styles.q} aria-hidden="true">
            ?
          </span>
          <Note notes={open.notes} id={`${kind}-gap-note`} />
          <button
            ref={closeButton}
            type="button"
            className={styles.close}
            aria-label="Close"
            onClick={() => {
              const inside = popover.current?.contains(document.activeElement);
              setOpen(null);
              if (inside && open.button.isConnected) open.button.focus();
            }}
          >
            ✕
          </button>
        </div>
      ) : null}
      {/* Back on a line Fennl can't read: the note under the box (above the keyboard on a
          phone), read out to screen readers. */}
      <div
        className={`${styles.lineNote} ${noteStyle ? styles.overKeyboard : ""}`}
        style={noteStyle}
        aria-live="polite"
        data-testid={`${kind}-line-note`}
      >
        {note ? (
          <>
            <span className={styles.q} aria-hidden="true">
              ?
            </span>
            <Note notes={note} />
          </>
        ) : null}
      </div>
      <p className="visually-hidden" aria-live="polite">
        {moved}
      </p>
    </div>
  );
});

/** The gaps of a typed line (from 0): what its "?" is about. */
function gapsOf(view: EditorView, line: number, kind: ListKind) {
  if (line + 1 > view.state.doc.lines) return [];
  return lineInfo(view.state.doc.line(line + 1).text, kind).gaps;
}
