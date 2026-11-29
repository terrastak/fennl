import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  applyFix,
  fromCaller,
  handSet,
  headingAt,
  linksNow,
  listEditorExtensions,
  replaceChoices,
  replaceLinks,
  sameChoices,
  setAttributes,
  setEditable,
  type CursorState,
  type LinkMark,
  type ListEditorEvents,
} from "./extensions";
import { fixLabel, gapNotes, type GapFix, type GapNote } from "./gapNotes";
import { callerChange, lineInfo, type EditorKind } from "./lineLooks";
import type { CardRecipe } from "../CardFace";
import { LinkPopover, type LinkPopoverMode } from "./LinkPopover";
import styles from "./listEditor.module.css";

/**
 * The Ingredients, Directions or Notes box (U28, owner's choices 2026-11-29): one CodeMirror
 * editor, the words as plain text with Fennl's looks drawn over them (see extensions.ts).
 * Controlled: `value` is the text; typing calls `onChange`; Undo and Redo call the caller, who
 * hands back the text to show. The Heading and Link a recipe buttons live with the caller and
 * call `toggleHeading()` and `link()`.
 *
 * The caller always takes the text `onChange` hands it (as its new `value`); to stop changes,
 * it sets `editable` to false, which the box shows at once.
 */

export interface ListEditorHandle {
  /** The Heading button: the cursor's line becomes a heading, or plain for good. */
  toggleHeading(): void;
  /**
   * The Link a recipe button: the menu of the cursor's line's link, or the finder when it has
   * none. Nothing on a heading or a blank line.
   */
  link(): void;
  focus(): void;
}

/** A line linked to a recipe: its typed line (from 0) and the recipe. */
export interface LineLink {
  line: number;
  recipeId: string;
}

export interface ListEditorProps {
  value: string;
  kind: EditorKind;
  /** What screen readers call the box. */
  label: string;
  describedBy?: string;
  /** False while editing is paused: the words show but can't be changed. */
  editable?: boolean;
  /**
   * `apart`: a paste, drop, cut, moved line or Fennl's suggested change, which is an undo step of
   * its own.
   */
  onChange(text: string, apart: boolean): void;
  onUndo(): void;
  onRedo(): void;
  /** Heading choices made with the button, by typed line (from 0), as the caller keeps them. */
  headingChoices?: ReadonlyMap<number, boolean>;
  onHeadingChange?(line: number, heading: boolean): void;
  /** Typed lines (from 0) linked to a recipe: the link mark in the margin. */
  links?: readonly LineLink[];
  /** The recipes a line may link to, for the link menu's card and the finder's matches (as the
   *  recipe list's cards show them). */
  recipes?: readonly CardRecipe[];
  /** Where a cover's picture is, on a page with no sign-in (CardFace); else the account's. */
  coverSrc?(hash: string): string;
  /** Whether a line may link to a recipe (never the recipe itself, or one making a loop). */
  canLinkTo?(recipeId: string): boolean;
  /** A link made or changed (a recipe), or taken away (null): an undo step of its own. */
  onLink?(line: number, recipeId: string | null): void;
  /** Open in the link's menu: go to the linked recipe. */
  onOpenLink?(recipeId: string): void;
  /** Where the cursor is (for the Heading and Link buttons' state). */
  onCursor?(cursor: CursorState): void;
}

const NO_CHOICES: ReadonlyMap<number, boolean> = new Map();
const NO_LINKS: readonly LineLink[] = [];
const NO_RECIPES: readonly CardRecipe[] = [];
const ANY = () => true;
const QUIET: ListEditorEvents = {
  change: () => {},
  undo: () => {},
  redo: () => {},
  heading: () => {},
  cursor: () => {},
  question: () => {},
  moved: () => {},
  link: () => {},
};

/** A wording in quotes never breaks between its number and the word after it ("1 Tbsp"). */
const keepTogether = (text: string) =>
  text.replace(/“[^”]*”/gu, (quoted) => quoted.replace(/(\d)\s+(?=\p{L})/gu, "$1\u00a0"));

function Note({
  notes,
  id,
  onFix,
}: {
  notes: readonly GapNote[];
  id?: string;
  /** Shown in the note behind a "?": the suggested changes as buttons. */
  onFix?: (fix: GapFix) => void;
}) {
  return (
    <div className={styles.noteWords} id={id}>
      {notes.map((n, i) => (
        <div key={i} className={styles.notePart}>
          <p>
            <strong>{keepTogether(n.title)}</strong> {keepTogether(n.body)}
            {!onFix && n.fixes.length > 0
              ? ` Fennl suggests ${n.fixes.map((f) => `“${f.shown}”`).join(" or ")}.`
              : null}
          </p>
          {onFix && n.fixes.length > 0 ? (
            <div className={styles.fixes}>
              {n.fixes.map((f) => (
                <button
                  key={`${f.from}:${f.insert}`}
                  type="button"
                  className={styles.fix}
                  onClick={() => onFix(f)}
                >
                  {keepTogether(fixLabel(f))}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Where a floating note goes in the box: below `anchor`, its left edge near it. */
function placeBelow(anchor: { top: number; bottom: number; left: number }, box: DOMRect) {
  return {
    top: anchor.bottom - box.top + 6,
    left: Math.max(0, Math.min(anchor.left - box.left - 16, box.width - 320)),
  };
}

/** Moves a floating note above its anchor when the screen (above a phone's keyboard) has no room. */
function flipIfNeeded(
  note: HTMLElement,
  box: HTMLElement,
  anchor: { top: number; bottom: number },
) {
  const screen = window.visualViewport;
  const top = screen ? screen.offsetTop : 0;
  const bottom = screen ? screen.offsetTop + screen.height : window.innerHeight;
  const height = note.getBoundingClientRect().height;
  if (anchor.bottom + 6 + height <= bottom || anchor.top - 6 - height < top) return;
  note.style.top = `${anchor.top - box.getBoundingClientRect().top - 6 - height}px`;
}

/** Something stuck over the page at a point (a page's sticky bar, a phone's top bar). */
function stuckAt(x: number, y: number, box: HTMLElement): Element | null {
  for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) {
    if (el === document.documentElement || box.contains(el)) return null;
    const position = getComputedStyle(el).position;
    if (position === "sticky" || position === "fixed") return el;
  }
  return null;
}

/**
 * How high a floating note can reach above `from` (in the window): the screen's top, or the
 * bottom of the nearest thing stuck over the page above it, so the note never goes under it.
 */
function clearTop(box: HTMLElement, x: number, from: number): number {
  const screen = window.visualViewport;
  const top = screen ? screen.offsetTop : 0;
  for (let y = from - 1; y > top; y -= 16) {
    const stuck = stuckAt(x, y, box);
    if (stuck) return Math.max(top, stuck.getBoundingClientRect().bottom);
  }
  return top;
}

/**
 * Places the link menu or finder by its line (`anchor`, in the box): below it, or above it when
 * only there it fits whole. When it fits on neither side (the finder's matches, above a phone's
 * keyboard), it goes where there's more room and its matches scroll.
 */
function placeLink(note: HTMLElement, box: HTMLElement, anchor: { top: number; bottom: number }) {
  const list = note.querySelector<HTMLElement>("[data-link-matches]");
  if (list) list.style.maxHeight = "";
  const inBox = box.getBoundingClientRect().top;
  const at = { top: inBox + anchor.top, bottom: inBox + anchor.bottom };
  const screen = window.visualViewport;
  const r = note.getBoundingClientRect();
  const top = clearTop(box, r.left + r.width / 2, at.top) + 6;
  const bottom = (screen ? screen.offsetTop + screen.height : window.innerHeight) - 6;
  const height = r.height;
  const below = bottom - (at.bottom + 6);
  const above = at.top - 6 - top;
  let up = false;
  if (height > below && height <= above) up = true;
  else if (height > below && list && above > below) up = true;
  const room = up ? above : below;
  if (list && height > room) {
    const listHeight = list.getBoundingClientRect().height;
    // Some of a match shows, whatever the room, to say the rest are a scroll away.
    const least = Math.min(listHeight, 48);
    list.style.maxHeight = `${Math.max(listHeight - (height - room), least)}px`;
  }
  const shown = note.getBoundingClientRect().height;
  note.style.top = `${(up ? at.top - 6 - shown : at.bottom + 6) - inBox}px`;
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
    recipes = NO_RECIPES,
    coverSrc,
    canLinkTo = ANY,
    onLink,
    onOpenLink,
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
    /** Opened with Alt+/: the cursor stays in the words. */
    byKey: boolean;
  } | null>(null);
  const [linkOpen, setLinkOpen] = useState<{
    line: number;
    mode: LinkPopoverMode;
    top: number;
    left: number;
    /** Where it floats from, in the box: the whole line (its link mark's, or the cursor's). */
    anchor: { top: number; bottom: number };
    mark: HTMLElement | null;
    /** Focus goes back to the words when it closes (it came from them, or from the button). */
    backToWords: boolean;
    /** It takes the focus as it opens (the finder's search box always does). */
    focus: boolean;
    /** Opened from the keyboard (the Link a recipe button): its first button takes the focus. */
    byKey: boolean;
    /** The box's words as it opened: it closes when they change under it. */
    text: string;
  } | null>(null);
  const popover = useRef<HTMLDivElement>(null);
  const linkPop = useRef<HTMLDivElement>(null);
  const [moved, setMoved] = useState("");
  const movedFrame = useRef(0);

  const byId = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  const marks: LinkMark[] = useMemo(
    () => links.map((l) => ({ line: l.line, title: byId.get(l.recipeId)?.title ?? "" })),
    [links, byId],
  );

  const openLink = (line: number, mark: HTMLElement | null, byButton: boolean) => {
    const v = view.current;
    const box = wrap.current;
    if (!v || !box || !linkableLine(v, kind, line)) return;
    const linked = links.some((l) => l.line === line);
    if (!linked && !byButton) return;
    // Below the whole line, so a long step it belongs to stays in view; from the mark's left.
    const block = v.lineBlockAt(v.state.doc.line(line + 1).from);
    const left = mark
      ? mark.getBoundingClientRect().left
      : v.contentDOM.getBoundingClientRect().left + 16;
    const anchor = {
      top: v.documentTop + block.top,
      bottom: v.documentTop + block.bottom,
      left,
    };
    const inBox = box.getBoundingClientRect();
    setOpen(null);
    setLinkOpen({
      line,
      mode: linked ? "menu" : "find",
      ...placeBelow(anchor, inBox),
      // Kept in the box, so it stays by its line however the page scrolls before it's placed.
      anchor: { top: anchor.top - inBox.top, bottom: anchor.bottom - inBox.top },
      mark,
      backToWords: byButton || v.hasFocus,
      focus: byButton || !v.hasFocus,
      byKey: byButton,
      text: v.state.doc.toString(),
    });
  };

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
    question: (line, button, byKey) => {
      const v = view.current;
      const box = wrap.current;
      if (!v || !box || line + 1 > v.state.doc.lines) return;
      const text = v.state.doc.line(line + 1).text;
      const gaps = gapsOf(v, line, kind);
      if (gaps.length === 0) return;
      setLinkOpen(null);
      setOpen({
        line,
        notes: gapNotes(text, gaps, kind === "directions" ? "step" : "ingredient"),
        ...placeBelow(button.getBoundingClientRect(), box.getBoundingClientRect()),
        button,
        byKey,
      });
    },
    // Emptied first, so a second move the same way is read out again.
    moved: (up) => {
      setMoved("");
      cancelAnimationFrame(movedFrame.current);
      movedFrame.current = requestAnimationFrame(() => setMoved(up ? "Moved up" : "Moved down"));
    },
    // Its own mark again closes the menu.
    link: (line, mark) => {
      if (linkOpen?.mark === mark && linkOpen.line === line) setLinkOpen(null);
      else openLink(line, mark, false);
    },
  };
  // Before the editor is made (effects run in order), and after every render.
  useLayoutEffect(() => {
    events.current = latest;
  });

  // What the editor starts from when it's made; kept in step afterwards by the effects below.
  const props = useRef({ value, label, describedBy, editable, headingChoices, marks });
  useLayoutEffect(() => {
    props.current = { value, label, describedBy, editable, headingChoices, marks };
  });

  // One editor for the box's life (a new one only for another kind of box).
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
      effects: [replaceChoices(handSet(v.state, start.headingChoices)), replaceLinks(start.marks)],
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
    view.current?.dispatch({ effects: setAttributes(label, describedBy, kind !== "notes") });
  }, [label, describedBy, kind]);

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
    if (
      now.length === marks.length &&
      now.every((m, i) => m.line === marks[i]?.line && m.title === marks[i]?.title)
    ) {
      return;
    }
    v.dispatch({ effects: replaceLinks(marks) });
  }, [marks]);

  useImperativeHandle(ref, () => ({
    toggleHeading: () => {
      const v = view.current;
      if (v && toggle.current) toggle.current(v);
    },
    link: () => {
      const v = view.current;
      if (!v) return;
      openLink(v.state.doc.lineAt(v.state.selection.main.head).number - 1, null, true);
    },
    focus: () => view.current?.focus(),
  }));

  // The note closes with ✕, Escape or a tap anywhere else, and when its line changes or its "?"
  // goes (typing on the line hides it; Enter above gives the line a new one).
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const inside = popover.current?.contains(document.activeElement);
      setOpen(null);
      if (open.byKey) view.current?.focus();
      else if (inside && open.button.isConnected) open.button.focus();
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
    if (!open || !v) return;
    if (!open.button.isConnected || gapsOf(v, open.line, kind).length === 0) setOpen(null);
  }, [value, cursor, open, kind]);
  // Opened below its "?", or above it when the screen (above a phone's keyboard) has no room below.
  useLayoutEffect(() => {
    const note = popover.current;
    const box = wrap.current;
    if (!open || !note || !box) return;
    flipIfNeeded(note, box, open.button.getBoundingClientRect());
  }, [open]);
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
  // Tapped while the box wasn't being typed in: the note itself takes the focus (as the link
  // menu does), so no button looks chosen and Tab reaches its change and ✕.
  const focusNote = useRef(false);
  useEffect(() => {
    if (open && !open.byKey && focusNote.current) popover.current?.focus({ preventScroll: true });
  }, [open]);

  // The link menu or finder: closes like the note, and when its line can't link any more (or,
  // for the menu, its link went: Undo).
  const closeLink = () => closeLinkFrom(linkOpen);
  /** Closes the link menu or finder, putting the focus back where it belongs. */
  function closeLinkFrom(from: { backToWords: boolean } | null) {
    const tookFocus = !!linkPop.current?.contains(document.activeElement);
    setLinkOpen(null);
    if (from?.backToWords) view.current?.focus();
    // Opened by a tap, it took the focus: back to the box, without bringing up a keyboard (the
    // mark itself is out of screen readers' way).
    else if (tookFocus) wrap.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!linkOpen) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      closeLinkFrom(linkOpen);
    };
    const tap = (e: PointerEvent) => {
      const t = e.target as Node;
      if (linkPop.current?.contains(t) || linkOpen.mark?.contains(t)) return;
      setLinkOpen(null);
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", tap);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", tap);
    };
  }, [linkOpen]);
  useEffect(() => {
    const v = view.current;
    if (!linkOpen || !v) return;
    const linked = links.some((l) => l.line === linkOpen.line);
    if (
      v.state.doc.toString() !== linkOpen.text ||
      !linkableLine(v, kind, linkOpen.line) ||
      (linkOpen.mode === "menu" && !linked)
    ) {
      setLinkOpen(null);
    }
  }, [linkOpen, links, value, kind, headingChoices]);
  // Placed by its line, and again when its size or the screen changes (a phone's keyboard).
  const linkAnchor = useRef<{ top: number; bottom: number } | null>(null);
  const placeLinkNow = useCallback(() => {
    const note = linkPop.current;
    const box = wrap.current;
    if (note && box && linkAnchor.current) placeLink(note, box, linkAnchor.current);
  }, []);
  useLayoutEffect(() => {
    const note = linkPop.current;
    linkAnchor.current = linkOpen?.anchor ?? null;
    if (!linkOpen || !note) return;
    placeLinkNow();
    if (linkOpen.focus && linkOpen.mode === "menu") {
      if (linkOpen.byKey) note.querySelector<HTMLElement>("button")?.focus();
      else note.focus({ preventScroll: true });
    }
  }, [linkOpen, placeLinkNow]);
  useEffect(() => {
    const screen = window.visualViewport;
    if (!linkOpen || !screen) return;
    screen.addEventListener("resize", placeLinkNow);
    return () => screen.removeEventListener("resize", placeLinkNow);
  }, [linkOpen, placeLinkNow]);
  // The line's link mark is ringed while its menu is open.
  useEffect(() => {
    const mark = linkOpen?.mark;
    if (!mark) return;
    mark.classList.add("cm-le-link-open");
    mark.setAttribute("aria-expanded", "true");
    return () => {
      mark.classList.remove("cm-le-link-open");
      mark.removeAttribute("aria-expanded");
    };
  }, [linkOpen]);

  const note = cursor?.note
    ? gapNotes(
        cursor.note.text,
        cursor.note.info.gaps,
        kind === "directions" ? "step" : "ingredient",
      )
    : null;

  const linkLine = linkOpen ? (value.split("\n")[linkOpen.line] ?? "") : "";
  const linkedId = linkOpen ? links.find((l) => l.line === linkOpen.line)?.recipeId : undefined;
  const linkedRecipe = linkedId ? byId.get(linkedId) : undefined;

  return (
    <div className={styles.wrap} ref={wrap} data-list={kind} tabIndex={-1}>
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
          tabIndex={-1}
          // A tap where another line's "?" is, under the note, opens that one's note instead.
          onPointerDown={(e) => {
            const target = e.target as Element;
            if (target.closest("button")) return;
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
          <Note
            notes={open.notes}
            id={`${kind}-gap-note`}
            onFix={(fix) => {
              const v = view.current;
              if (!v) return;
              // Back in the words when the note came from them (Alt+/, or a tap while typing).
              const back = open.byKey || v.hasFocus || !focusNote.current;
              applyFix(v, open.line, fix);
              setOpen(null);
              if (back) v.focus();
              // The note had the focus (a tap): to the box, without bringing up a keyboard.
              else wrap.current?.focus({ preventScroll: true });
            }}
          />
          <button
            type="button"
            className={styles.close}
            aria-label="Close"
            onClick={() => {
              const inside = popover.current?.contains(document.activeElement);
              setOpen(null);
              if (open.byKey) view.current?.focus();
              else if (inside && open.button.isConnected) open.button.focus();
            }}
          >
            ✕
          </button>
        </div>
      ) : null}
      {linkOpen ? (
        <LinkPopover
          // A new finder (an empty search) for each line and each opening.
          key={`${linkOpen.line}:${linkOpen.mode}:${linkOpen.top}`}
          ref={linkPop}
          mode={linkOpen.mode}
          lineText={linkLine.trim()}
          linked={linkedRecipe ?? null}
          linkGone={!!linkedId && !linkedRecipe}
          recipes={recipes}
          coverSrc={coverSrc}
          canLinkTo={canLinkTo}
          top={linkOpen.top}
          left={linkOpen.left}
          onClose={() => closeLink()}
          onOpen={
            onOpenLink && linkedId
              ? () => {
                  setLinkOpen(null);
                  onOpenLink(linkedId);
                }
              : undefined
          }
          onChange={() => setLinkOpen({ ...linkOpen, mode: "find", focus: true })}
          onUnlink={() => {
            onLink?.(linkOpen.line, null);
            closeLink();
          }}
          onPick={(id) => {
            onLink?.(linkOpen.line, id);
            closeLink();
          }}
          onResize={placeLinkNow}
        />
      ) : null}
      {/* On a line Fennl can't read, its note is read out to screen readers (who can't reach the
          "?"; Alt+/ opens it for anyone on a keyboard); never shown, so nothing moves. */}
      {kind !== "notes" ? (
        <div className="visually-hidden" aria-live="polite" data-testid={`${kind}-line-note`}>
          {note ? <Note notes={note} /> : null}
        </div>
      ) : null}
      <p className="visually-hidden" aria-live="polite">
        {moved}
      </p>
    </div>
  );
});

/** The gaps of a typed line (from 0): what its "?" is about. */
function gapsOf(view: EditorView, line: number, kind: EditorKind) {
  if (line + 1 > view.state.doc.lines) return [];
  return lineInfo(view.state.doc.line(line + 1).text, kind).gaps;
}

/** Whether typed line `line` (from 0) can link to a recipe: it has words and isn't a heading. */
function linkableLine(view: EditorView, kind: EditorKind, line: number) {
  if (kind === "notes" || line + 1 > view.state.doc.lines) return false;
  const info = lineInfo(view.state.doc.line(line + 1).text, kind);
  return !info.blank && !headingAt(view.state, line, info);
}
