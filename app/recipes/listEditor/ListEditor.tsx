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
  linkWords,
  linksNow,
  listEditorExtensions,
  previewHeading,
  previewNow,
  replaceChoices,
  replaceLinks,
  replaceWordSpans,
  sameChoices,
  setAttributes,
  setEditable,
  unlinkWords,
  wordLinkAt,
  wordSpansOf,
  type CursorState,
  type LinkMark,
  type ListEditorEvents,
} from "./extensions";
import { BoxMenu, SelectionToolbar, type BoxMenuItem } from "./BoxTools";
import { fixLabel, gapNotes, type GapFix, type GapNote } from "./gapNotes";
import { callerChange, lineInfo, type EditorKind, type WordSpan } from "./lineLooks";
import type { CardRecipe } from "../CardFace";
import { LinkPopover, type LinkPopoverMode } from "./LinkPopover";
import styles from "./listEditor.module.css";

/**
 * The Ingredients, Directions or Notes box (U28, owner's choices 2026-11-29): one CodeMirror
 * editor, the words as plain text with Fennl's looks drawn over them (see extensions.ts). Loaded
 * only with the screens that use it, through LazyListEditor.tsx (CodeMirror stays out of the
 * recipe list's and recipe page's files).
 * Controlled: `value` is the text; typing calls `onChange`; Undo and Redo call the caller, who
 * hands back the text to show.
 *
 * Headings and links where the words are (U49, owner's choices 2026-12-07): selected words get a
 * small toolbar with Heading (⌘B) and Link to a recipe (⌘K), also on a right-click; an empty
 * line with the cursor shows faint Heading and Link a recipe buttons; ⌘K with nothing selected
 * types the chosen recipe's name, linked; linked words are underlined, and the cursor on them
 * shows their recipe's card (Open, Change, Remove link).
 *
 * The caller always takes the text `onChange` hands it (as its new `value`); to stop changes,
 * it sets `editable` to false, which the box shows at once.
 */

export interface ListEditorHandle {
  /** Heading: the cursor's line becomes a heading, or plain for good. */
  toggleHeading(): void;
  /** ⌘K: the selected words' finder, the cursor's link's card, or the finder to type a name. */
  link(): void;
  focus(): void;
}

/** A line linked to a recipe as a whole (before U49): its typed line (from 0) and the recipe. */
export interface LineLink {
  line: number;
  recipeId: string;
}

export interface ListEditorProps {
  value: string;
  kind: EditorKind;
  /** What screen readers call the box. */
  label: string;
  describedBy?: string | undefined;
  /** False while editing is paused: the words show but can't be changed. */
  editable?: boolean | undefined;
  /**
   * `apart`: a paste, drop, cut, moved line or Fennl's suggested change, which is an undo step of
   * its own.
   */
  onChange(text: string, apart: boolean, spans: WordSpan[]): void;
  onUndo(): void;
  onRedo(): void;
  /** Heading choices made with the button, by typed line (from 0), as the caller keeps them. */
  headingChoices?: ReadonlyMap<number, boolean> | undefined;
  onHeadingChange?(line: number, heading: boolean): void;
  /** Typed lines (from 0) linked to a recipe as a whole (before U49): underlined. */
  links?: readonly LineLink[] | undefined;
  /** Linked words (U49), as the caller keeps them. */
  wordLinks?: readonly WordSpan[] | undefined;
  /** Words linked, their link changed, or unlinked (U49): an undo step of its own. */
  onWordLinks?(spans: WordSpan[]): void;
  /** The recipes a line may link to, for the link menu's card and the finder's matches (as the
   *  recipe list's cards show them). */
  recipes?: readonly CardRecipe[] | undefined;
  /** Whether a line may link to a recipe (never the recipe itself, or one making a loop). */
  canLinkTo?(recipeId: string): boolean;
  /** A whole line's link changed (a recipe), or taken away (null): an undo step of its own. */
  onLink?(line: number, recipeId: string | null): void;
  /** Open in the link's menu: go to the linked recipe. */
  onOpenLink?(recipeId: string): void;
  /** Where the cursor is (for the Heading and Link buttons' state). */
  onCursor?(cursor: CursorState): void;
  /** The most characters the box holds (set when the box is made). */
  maxLength?: number | undefined;
  /** Shown faintly while the box is empty (set when the box is made). */
  placeholder?: string | undefined;
  /** Escape in the words with nothing floating open (the note card cancels). */
  onEscape?(): void;
  /** Ctrl+Enter or ⌘Enter in the words (the note card saves). */
  onSubmit?(): void;
  /** No frame of its own: it sits in a card that is the box (the note card). */
  bare?: boolean | undefined;
  /** Takes the focus as soon as it's made (the note card, however long the box took to load). */
  autoFocus?: boolean | undefined;
}

const NO_CHOICES: ReadonlyMap<number, boolean> = new Map();
const NO_LINKS: readonly LineLink[] = [];
const NO_SPANS: readonly WordSpan[] = [];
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
  wordLinks: () => {},
  linkKey: () => false,
  emptyTool: () => {},
  contextMenu: () => false,
  selection: () => {},
  escape: () => false,
  submit: () => false,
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

/**
 * Something stuck over the page at a point (a page's sticky bar, a phone's top or tab bar), found
 * even under the box's own floating note or menu (which can sit above it, as the note card's does
 * on a recipe's page).
 */
function stuckAt(x: number, y: number, box: HTMLElement): Element | null {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el === document.documentElement || el === document.body) continue;
    if (box.contains(el) || el.contains(box)) continue;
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
 * How low a floating note can reach below `from` (in the window): the screen's bottom (above a
 * phone's keyboard), or the top of the nearest thing stuck over the page below it (a phone's tab
 * bar), so the note never goes under it.
 */
function clearBottom(box: HTMLElement, x: number, from: number): number {
  const screen = window.visualViewport;
  const bottom = screen ? screen.offsetTop + screen.height : window.innerHeight;
  for (let y = from + 1; y < bottom; y += 16) {
    const stuck = stuckAt(x, y, box);
    if (stuck) return Math.min(bottom, stuck.getBoundingClientRect().top);
  }
  return bottom;
}

/** The finder's matches scroll when there's no room for them all: at most this much shorter. */
function fitList(list: HTMLElement, height: number, room: number) {
  if (height <= room) return;
  const listHeight = list.getBoundingClientRect().height;
  // Some of a match shows, whatever the room, to say the rest are a scroll away.
  const least = Math.min(listHeight, 48);
  list.style.maxHeight = `${Math.max(listHeight - (height - room), least)}px`;
}

/**
 * Scrolls the page by up to `by`, answering how far it went (nothing for a page that can't). Never
 * past the page's own end: the menu or finder (`note`, placed over the page) can hang below it, and
 * scrolling into that would carry the computer's left panel up off the screen with the frame.
 */
function scrollPage(by: number, note: HTMLElement): number {
  const was = window.scrollY;
  if (by > 0) {
    const shown = note.style.display;
    note.style.display = "none";
    const end = document.documentElement.scrollHeight - window.innerHeight;
    note.style.display = shown;
    by = Math.min(by, Math.max(0, end - was));
  }
  if (by === 0) return 0;
  window.scrollBy({ top: by, behavior: "instant" });
  return window.scrollY - was;
}

/**
 * Places the link menu or finder by its line (`anchor`, in the box): below it, or above it when
 * only there it fits whole. When it fits on neither side (the finder's matches on a short screen),
 * the page first scrolls the line up, under whatever is stuck at the top (`scroll`, as it opens),
 * then it goes where there's more room and its matches scroll.
 *
 * `grow`: its matches changed (Show all, Show more, a search): it stays where it is, so the search
 * box doesn't move under the finger or pointer, and grows downward, the page scrolling up for room.
 */
function placeLink(
  note: HTMLElement,
  box: HTMLElement,
  anchor: { top: number; bottom: number },
  how: { scroll: boolean; grow: boolean },
) {
  const list = note.querySelector<HTMLElement>("[data-link-matches]");
  if (list) list.style.maxHeight = "";
  const r = note.getBoundingClientRect();
  const x = r.left + r.width / 2;
  if (how.grow && list) {
    let top = r.top;
    const highest = clearTop(box, x, top) + 6;
    // Pushed under something stuck at the top (the page scrolled): placed by its line again.
    if (top >= highest - 1) {
      const bottom = clearBottom(box, x, top) - 6;
      const short = r.height - (bottom - top);
      if (short > 0 && top > highest) top -= scrollPage(Math.min(short, top - highest), note);
      fitList(list, r.height, bottom - top);
      // Measured again once capped (a scrolling list can change the rest's layout).
      const over = note.getBoundingClientRect().bottom - bottom;
      if (over > 0) {
        const listHeight = list.getBoundingClientRect().height;
        list.style.maxHeight = `${Math.max(listHeight - over, Math.min(listHeight, 48))}px`;
      }
      return;
    }
    how = { scroll: true, grow: false };
  }
  const inBox = box.getBoundingClientRect().top;
  const at = { top: inBox + anchor.top, bottom: inBox + anchor.bottom };
  const top = clearTop(box, x, at.top) + 6;
  const bottom = clearBottom(box, x, at.bottom) - 6;
  const height = r.height;
  const below = bottom - (at.bottom + 6);
  const above = at.top - 6 - top;
  // Its line under something stuck at the top (a sticky bar): the page scrolls it back into view.
  // The finder too big for either side: the page scrolls the line up, for the most room below.
  if (
    how.scroll &&
    (above < 0 || (list && height > below && height > above && above > 0)) &&
    scrollPage(above, note)
  ) {
    placeLink(note, box, anchor, { scroll: false, grow: false });
    return;
  }
  let up = false;
  if (height > below && height <= above) up = true;
  else if (height > below && list && above > below) up = true;
  if (list) fitList(list, height, up ? above : below);
  const shown = note.getBoundingClientRect().height;
  let y = up ? at.top - 6 - shown : at.bottom + 6;
  // Too tall even so (a match at least shows): over its line rather than under a bar.
  y = Math.max(top, Math.min(y, bottom - shown));
  note.style.top = `${y - inBox}px`;
}

/**
 * What the link card or finder is about: words linked or to link (`recipeId` null for words not
 * linked yet), the cursor where a chosen recipe's name is typed, or a line linked as a whole
 * (before U49).
 */
type LinkTarget =
  | { kind: "words"; from: number; to: number; recipeId: string | null }
  | { kind: "insert"; at: number }
  | { kind: "line"; line: number };

const sameTarget = (a: LinkTarget, b: LinkTarget) => JSON.stringify(a) === JSON.stringify(b);

/** Whether this is a laptop's pointer (a right-click opens the box's own menu). */
const finePointer = () =>
  typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)").matches === true;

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
    wordLinks = NO_SPANS,
    onWordLinks,
    recipes = NO_RECIPES,
    canLinkTo = ANY,
    onLink,
    onOpenLink,
    onCursor,
    maxLength,
    placeholder,
    onEscape,
    onSubmit,
    bare = false,
    autoFocus = false,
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
    target: LinkTarget;
    mode: LinkPopoverMode;
    top: number;
    left: number;
    /** Where it floats from, in the box: the words' (or the cursor's, or the line's) rows. */
    anchor: { top: number; bottom: number };
    /** Focus goes back to the words when it closes. */
    backToWords: boolean;
    /** It takes the focus as it opens (the finder's search box always does). */
    focus: boolean;
    /** Opened from the keyboard: its first button takes the focus. */
    byKey: boolean;
    /**
     * Shown because the cursor is on linked words: it never takes the focus, and closes when the
     * cursor leaves them or something is typed.
     */
    quiet: boolean;
    /** The box's words as it opened: a finder closes when they change under it. */
    text: string;
  } | null>(null);
  const [tools, setTools] = useState<{
    below: boolean;
    top: number;
    left: number;
    line: number;
    heading: boolean;
    canLink: boolean;
  } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; groups: BoxMenuItem[][] } | null>(null);
  const popover = useRef<HTMLDivElement>(null);
  const linkPop = useRef<HTMLDivElement>(null);
  const [moved, setMoved] = useState("");
  const movedFrame = useRef(0);
  /** A mouse button is held in the words: the toolbar waits until it's let go. */
  const pressing = useRef(false);
  const toolsFrame = useRef(0);

  const byId = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  const marks: LinkMark[] = useMemo(
    () => links.map((l) => ({ line: l.line, title: byId.get(l.recipeId)?.title ?? "" })),
    [links, byId],
  );

  /** Whether typed line `line` can take a link: not a heading (a blank one can, U48). */
  const canLinkLine = (v: EditorView, line: number) => linkableLine(v, kind, line);

  /** The rows a range covers, in the box, and where its first letter is. */
  const rowsOf = (v: EditorView, from: number, to: number) => {
    const el = wrap.current;
    if (!el) return null;
    const box = el.getBoundingClientRect();
    const a = v.coordsAtPos(from, 1) ?? v.coordsAtPos(from);
    const b = v.coordsAtPos(to, -1) ?? v.coordsAtPos(to) ?? a;
    if (!a || !b) return null;
    return {
      top: Math.min(a.top, b.top) - box.top,
      bottom: Math.max(a.bottom, b.bottom) - box.top,
      left: a.left,
    };
  };

  /** Opens the finder or a link's card for `target`, under its words. */
  const openLink = (
    target: LinkTarget,
    mode: LinkPopoverMode,
    how: { byKey: boolean; quiet?: boolean },
  ) => {
    const v = view.current;
    const box = wrap.current;
    if (!v || !box) return;
    let rows: { top: number; bottom: number; left: number } | null;
    if (target.kind === "line") {
      if (target.line + 1 > v.state.doc.lines) return;
      const block = v.lineBlockAt(v.state.doc.line(target.line + 1).from);
      const inBox = box.getBoundingClientRect();
      rows = {
        top: v.documentTop + block.top - inBox.top,
        bottom: v.documentTop + block.bottom - inBox.top,
        left: v.contentDOM.getBoundingClientRect().left + 16,
      };
    } else if (target.kind === "words") rows = rowsOf(v, target.from, target.to);
    else rows = rowsOf(v, target.at, target.at);
    if (!rows) return;
    const inBox = box.getBoundingClientRect();
    const quiet = how.quiet ?? false;
    setOpen(null);
    setTools(null);
    if (previewNow(v.state) !== null) v.dispatch({ effects: previewHeading(null) });
    setLinkOpen({
      target,
      mode,
      ...placeBelow(
        { top: rows.top + inBox.top, bottom: rows.bottom + inBox.top, left: rows.left },
        inBox,
      ),
      anchor: { top: rows.top, bottom: rows.bottom },
      backToWords: !quiet,
      focus: !quiet,
      byKey: how.byKey,
      quiet,
      text: v.state.doc.toString(),
    });
  };

  /**
   * The link the cursor is on: linked words, or a line linked as a whole. `inside`: strictly within
   * the words (their card shows only then, so it never pops up while typing on from a link's end,
   * or as a link is made).
   */
  const linkHere = (v: EditorView, inside = false): LinkTarget | null => {
    const head = v.state.selection.main.head;
    const words = wordLinkAt(v.state, head, inside);
    if (words) return { kind: "words", ...words };
    const line = v.state.doc.lineAt(head);
    if (!links.some((l) => l.line === line.number - 1)) return null;
    if (inside) {
      const at = head - line.from;
      const lead = line.text.length - line.text.trimStart().length;
      if (at <= lead || at >= line.text.trimEnd().length) return null;
    }
    return { kind: "line", line: line.number - 1 };
  };

  /** ⌘K, the toolbar's Link and the empty line's: the finder, or the cursor's link's card. */
  const linkKey = (byKey: boolean): boolean => {
    const v = view.current;
    if (!v || v.state.readOnly) return false;
    const sel = v.state.selection.main;
    const line = v.state.doc.lineAt(sel.head);
    if (!canLinkLine(v, line.number - 1)) return true;
    if (!sel.empty) {
      // Words on one line only.
      if (v.state.doc.lineAt(sel.from).number !== v.state.doc.lineAt(sel.to).number) return true;
      openLink({ kind: "words", from: sel.from, to: sel.to, recipeId: null }, "find", { byKey });
      return true;
    }
    const here = linkHere(v);
    if (here) openLink(here, "menu", { byKey });
    else openLink({ kind: "insert", at: sel.head }, "find", { byKey });
    return true;
  };

  /** Shows or hides the toolbar over the selected words, and the card of the cursor's link. */
  const follow = () => {
    cancelAnimationFrame(toolsFrame.current);
    toolsFrame.current = requestAnimationFrame(() => {
      const v = view.current;
      if (!v || !wrap.current) return;
      const sel = v.state.selection.main;
      const focused = v.hasFocus;
      if (focused && !sel.empty && !pressing.current && !v.state.readOnly && !menu) {
        const rows = rowsOf(v, sel.from, sel.to);
        const lineNo = v.state.doc.lineAt(sel.head).number;
        const info = lineInfo(v.state.doc.line(lineNo).text, kind);
        const oneLine = v.state.doc.lineAt(sel.from).number === v.state.doc.lineAt(sel.to).number;
        const heading = headingAt(v.state, lineNo - 1, info);
        if (rows) {
          const below = !finePointer();
          setTools({
            below,
            top: below ? rows.bottom + 8 : rows.top - 8,
            left: Math.max(0, rows.left - wrap.current.getBoundingClientRect().left),
            line: lineNo,
            heading,
            canLink: oneLine && !heading,
          });
        }
      } else {
        setTools(null);
        if (previewNow(v.state) !== null) v.dispatch({ effects: previewHeading(null) });
      }
      // The cursor on linked words: their card, quietly (the cursor stays in the words).
      setLinkOpen((now) => {
        if (now && !now.quiet) return now;
        const here = focused && sel.empty ? linkHere(v, true) : null;
        if (!here) return null;
        if (now && sameTarget(now.target, here)) return now;
        queueMicrotask(() => openLink(here, "menu", { byKey: false, quiet: true }));
        return now;
      });
    });
  };

  // The latest callbacks, read by the editor when something happens.
  const events = useRef<ListEditorEvents>(QUIET);
  const latest: ListEditorEvents = {
    change: (text, apart, spans) => {
      // Typing closes a link's card (it comes back when the cursor is on the words again).
      setLinkOpen((now) => (now?.quiet ? null : now));
      onChange(text, apart, spans);
    },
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
    wordLinks: (spans) => onWordLinks?.(spans),
    linkKey: () => linkKey(true),
    emptyTool: (tool) => {
      const v = view.current;
      if (!v) return;
      if (tool === "heading") toggle.current?.(v);
      else linkKey(false);
    },
    contextMenu: (event) => {
      const v = view.current;
      if (!v || !finePointer()) return false;
      // Where the click was, unless it was in the selected words.
      const pos = v.posAtCoords({ x: event.clientX, y: event.clientY });
      const sel = v.state.selection.main;
      if (pos !== null && (sel.empty || pos < sel.from || pos > sel.to)) {
        v.dispatch({ selection: { anchor: pos } });
      }
      v.focus();
      openMenu(event.clientX, event.clientY);
      return true;
    },
    selection: follow,
    escape: () => {
      if (!onEscape) return false;
      onEscape();
      return true;
    },
    submit: () => {
      if (!onSubmit) return false;
      onSubmit();
      return true;
    },
  };

  /** The right-click menu: Heading, the link's tools, then Cut, Copy and Paste. */
  const openMenu = (x: number, y: number) => {
    const v = view.current;
    if (!v) return;
    const sel = v.state.selection.main;
    const lineNo = v.state.doc.lineAt(sel.head).number;
    const info = lineInfo(v.state.doc.line(lineNo).text, kind);
    const heading = headingAt(v.state, lineNo - 1, info);
    const here = sel.empty ? linkHere(v) : null;
    const readOnly = v.state.readOnly;
    const hereId =
      here?.kind === "words"
        ? here.recipeId
        : here?.kind === "line"
          ? links.find((l) => l.line === here.line)?.recipeId
          : undefined;
    const title = hereId ? byId.get(hereId)?.title : undefined;
    const linkItems: BoxMenuItem[] = here
      ? [
          ...(hereId && title && onOpenLink
            ? [{ words: `Open ${title}`, run: () => onOpenLink(hereId) }]
            : []),
          {
            words: "Change link…",
            run: () => openLink(here, "find", { byKey: true }),
            disabled: readOnly,
          },
          { words: "Remove link", run: () => removeLink(here), disabled: readOnly },
        ]
      : [
          {
            words: "Link to a recipe…",
            keys: "K",
            run: () => linkKey(true),
            disabled:
              readOnly ||
              heading ||
              v.state.doc.lineAt(sel.from).number !== v.state.doc.lineAt(sel.to).number,
          },
        ];
    const copy = (cut: boolean) => {
      const words = v.state.sliceDoc(sel.from, sel.to);
      void navigator.clipboard?.writeText(words).catch(() => {});
      if (cut && !readOnly) {
        v.dispatch({
          changes: { from: sel.from, to: sel.to },
          selection: { anchor: sel.from },
          userEvent: "delete.cut",
        });
      }
    };
    setTools(null);
    setLinkOpen(null);
    setMenu({
      x,
      y,
      groups: [
        [
          {
            words: heading ? "Not a heading" : "Heading",
            keys: "B",
            run: () => toggle.current?.(v),
            disabled: readOnly,
          },
          ...linkItems,
        ],
        [
          { words: "Cut", run: () => copy(true), disabled: sel.empty || readOnly },
          { words: "Copy", run: () => copy(false), disabled: sel.empty },
          {
            words: "Paste",
            disabled: readOnly || !navigator.clipboard?.readText,
            run: () => {
              void navigator.clipboard
                .readText()
                .then((words) => {
                  const now = v.state.selection.main;
                  v.dispatch({
                    changes: { from: now.from, to: now.to, insert: words },
                    selection: { anchor: now.from + words.length },
                    userEvent: "input.paste",
                  });
                })
                .catch(() => {});
            },
          },
        ],
      ],
    });
  };

  /** Takes a link away: linked words' (the words stay), or a whole line's. */
  const removeLink = (target: LinkTarget) => {
    const v = view.current;
    if (!v) return;
    if (target.kind === "words") v.dispatch({ effects: unlinkWords(target.from, target.to) });
    else if (target.kind === "line") onLink?.(target.line, null);
  };

  // Escape belongs to a floating note or menu while one is open.
  const floating = useRef(false);
  useLayoutEffect(() => {
    floating.current = open !== null || (linkOpen !== null && !linkOpen.quiet) || menu !== null;
  });
  // Before the editor is made (effects run in order), and after every render.
  useLayoutEffect(() => {
    events.current = latest;
  });

  // What the editor starts from when it's made; kept in step afterwards by the effects below.
  const props = useRef({
    value,
    label,
    describedBy,
    editable,
    headingChoices,
    marks,
    wordLinks,
    maxLength,
    placeholder,
    autoFocus,
  });
  useLayoutEffect(() => {
    props.current = {
      value,
      label,
      describedBy,
      editable,
      headingChoices,
      marks,
      wordLinks,
      maxLength,
      placeholder,
      autoFocus,
    };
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
      maxLength: start.maxLength,
      placeholder: start.placeholder,
      floating: () => floating.current,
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
      effects: [
        replaceChoices(handSet(v.state, start.headingChoices)),
        replaceLinks(start.marks),
        replaceWordSpans(start.wordLinks),
      ],
      annotations: fromCaller.of(true),
    });
    view.current = v;
    // A frame later, once CodeMirror is listening for it (focused straight away, the box never
    // learns it has the cursor).
    const frame = start.autoFocus ? requestAnimationFrame(() => v.focus()) : 0;
    return () => {
      cancelAnimationFrame(frame);
      v.destroy();
      view.current = null;
    };
  }, [kind]);

  // A new label or description (a problem shown under the box) changes the box in place, so the
  // cursor and the phone's keyboard stay.
  useLayoutEffect(() => {
    view.current?.dispatch({ effects: setAttributes(label, describedBy, kind) });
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

  // The caller's linked words (Undo, Redo, a link kept without its spaces): the box's replaced
  // when they differ.
  useLayoutEffect(() => {
    const v = view.current;
    if (!v || JSON.stringify(wordSpansOf(v.state)) === JSON.stringify(wordLinks)) return;
    v.dispatch({ effects: replaceWordSpans(wordLinks), annotations: fromCaller.of(true) });
  }, [wordLinks, value]);

  useImperativeHandle(ref, () => ({
    toggleHeading: () => {
      const v = view.current;
      if (v && toggle.current) toggle.current(v);
    },
    link: () => void linkKey(true),
    focus: () => view.current?.focus(),
  }));

  // The toolbar waits while a mouse button is held in the words (choosing them), and follows the
  // page as it scrolls.
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (mount.current?.contains(e.target as Node)) pressing.current = true;
    };
    const up = () => {
      if (!pressing.current) return;
      pressing.current = false;
      follow();
    };
    // Only the toolbar follows the page as it scrolls.
    const scrolled = () => {
      if (tools) follow();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      window.removeEventListener("scroll", scrolled);
    };
  });
  useEffect(() => () => cancelAnimationFrame(toolsFrame.current), []);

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

  // The link card or finder: closes like the note, and when what it's about can't take a link
  // any more (or, for a card, its link went: Undo).
  const closeLink = () => closeLinkFrom(linkOpen);
  /** Closes the link card or finder, putting the focus back where it belongs. */
  function closeLinkFrom(from: { backToWords: boolean } | null) {
    const tookFocus = !!linkPop.current?.contains(document.activeElement);
    setLinkOpen(null);
    if (from?.backToWords) view.current?.focus();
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
      if (linkPop.current?.contains(t)) return;
      // A click in the words: the card follows the cursor (shown again on linked words).
      if (linkOpen.quiet && mount.current?.contains(t)) return;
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
    const t = linkOpen.target;
    const line =
      t.kind === "line"
        ? t.line
        : v.state.doc.lineAt(t.kind === "words" ? t.from : t.at).number - 1;
    const gone =
      (t.kind === "line" && linkOpen.mode === "menu" && !links.some((l) => l.line === t.line)) ||
      (t.kind === "words" &&
        t.recipeId !== null &&
        linkOpen.mode === "menu" &&
        !wordLinkAt(v.state, t.from));
    if (
      (!linkOpen.quiet && v.state.doc.toString() !== linkOpen.text) ||
      !linkableLine(v, kind, line) ||
      gone
    ) {
      setLinkOpen(null);
    }
  }, [linkOpen, links, wordLinks, value, kind, headingChoices]);
  // Placed by its words, and again when its size or the screen changes (a phone's keyboard).
  const linkAnchor = useRef<{ top: number; bottom: number } | null>(null);
  const placeLinkNow = useCallback((how = { scroll: false, grow: false }) => {
    const note = linkPop.current;
    const box = wrap.current;
    if (note && box && linkAnchor.current) placeLink(note, box, linkAnchor.current, how);
  }, []);
  const placeOnResize = useCallback(() => placeLinkNow(), [placeLinkNow]);
  // Placed again a frame later: the page can settle after the matches grow (its end moving, the
  // browser keeping the scroll inside it), which moves the finder.
  const growLink = useCallback(() => {
    placeLinkNow({ scroll: false, grow: true });
    requestAnimationFrame(() => placeLinkNow({ scroll: false, grow: true }));
  }, [placeLinkNow]);
  useLayoutEffect(() => {
    const note = linkPop.current;
    linkAnchor.current = linkOpen?.anchor ?? null;
    if (!linkOpen || !note) return;
    placeLinkNow({ scroll: !linkOpen.quiet, grow: false });
    if (linkOpen.focus && linkOpen.mode === "menu") {
      if (linkOpen.byKey) note.querySelector<HTMLElement>("button")?.focus();
      else note.focus({ preventScroll: true });
    }
  }, [linkOpen, placeLinkNow]);
  useEffect(() => {
    const screen = window.visualViewport;
    if (!linkOpen || !screen) return;
    screen.addEventListener("resize", placeOnResize);
    return () => screen.removeEventListener("resize", placeOnResize);
  }, [linkOpen, placeOnResize]);

  const note = cursor?.note
    ? gapNotes(
        cursor.note.text,
        cursor.note.info.gaps,
        kind === "directions" ? "step" : "ingredient",
      )
    : null;

  // What the card or finder shows: the words (or the line) it's about, and the recipe linked.
  const target = linkOpen?.target ?? null;
  const v = view.current;
  const targetWords =
    !target || !v
      ? ""
      : target.kind === "words"
        ? v.state.sliceDoc(target.from, target.to)
        : target.kind === "line"
          ? (value.split("\n")[target.line] ?? "")
          : v.state.doc.lineAt(Math.min(target.at, v.state.doc.length)).text;
  const linkedId = !target
    ? undefined
    : target.kind === "words"
      ? (target.recipeId ?? undefined)
      : target.kind === "line"
        ? links.find((l) => l.line === target.line)?.recipeId
        : undefined;
  const linkedRecipe = linkedId ? byId.get(linkedId) : undefined;

  /** A recipe chosen in the finder: linked to the words, its name typed in, or the line's. */
  const pick = (id: string) => {
    const now = view.current;
    const t = linkOpen?.target;
    if (!now || !t) return;
    if (t.kind === "line") onLink?.(t.line, id);
    else if (t.kind === "words") {
      now.dispatch({
        effects: linkWords(t.from, t.to, id),
        selection: EditorSelection.cursor(t.to),
      });
    } else {
      // Nothing chosen: the recipe's name, typed in and linked (owner's idea 2026-12-07).
      const title = byId.get(id)?.title.trim() ?? "";
      if (title) {
        const at = Math.min(t.at, now.state.doc.length);
        const before = now.state.sliceDoc(Math.max(0, at - 1), at);
        const after = now.state.sliceDoc(at, at + 1);
        const lead = before && !/\s/.test(before) ? " " : "";
        const tail = after && !/[\s.,;:!?)]/.test(after) ? " " : "";
        const from = at + lead.length;
        now.dispatch({
          changes: { from: at, insert: `${lead}${title}${tail}` },
          effects: linkWords(from, from + title.length, id),
          selection: EditorSelection.cursor(from + title.length),
          userEvent: "input.link",
        });
      }
    }
    closeLink();
  };

  return (
    <div
      className={styles.wrap}
      ref={wrap}
      data-list={kind}
      data-bare={bare ? "" : undefined}
      tabIndex={-1}
    >
      <div
        className={styles.box}
        ref={mount}
        onPointerDownCapture={() => {
          focusNote.current = !view.current?.hasFocus;
        }}
      />
      {tools && !linkOpen && !open && !menu ? (
        <SelectionToolbar
          top={tools.top}
          left={tools.left}
          below={tools.below}
          heading={tools.heading}
          canLink={tools.canLink}
          onHeading={() => {
            const now = view.current;
            if (!now) return;
            if (previewNow(now.state) !== null) now.dispatch({ effects: previewHeading(null) });
            toggle.current?.(now);
            follow();
          }}
          onPreview={(on) =>
            view.current?.dispatch({ effects: previewHeading(on ? tools.line : null) })
          }
          onLink={() => linkKey(false)}
        />
      ) : null}
      {menu ? (
        <BoxMenu
          x={menu.x}
          y={menu.y}
          groups={menu.groups}
          onClose={(refocus) => {
            setMenu(null);
            if (refocus) view.current?.focus();
          }}
        />
      ) : null}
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
          // A new finder (an empty search) for each target and each opening.
          key={`${JSON.stringify(linkOpen.target)}:${linkOpen.mode}:${linkOpen.top}`}
          ref={linkPop}
          mode={linkOpen.mode}
          lineText={targetWords.trim()}
          linked={linkedRecipe ?? null}
          linkGone={!!linkedId && !linkedRecipe}
          recipes={recipes}
          canLinkTo={canLinkTo}
          top={linkOpen.top}
          left={linkOpen.left}
          keepFocus={linkOpen.quiet}
          onClose={() => closeLink()}
          onOpen={
            onOpenLink && linkedId
              ? () => {
                  setLinkOpen(null);
                  onOpenLink(linkedId);
                }
              : undefined
          }
          onChange={() =>
            setLinkOpen({ ...linkOpen, mode: "find", focus: true, quiet: false, backToWords: true })
          }
          onUnlink={() => {
            removeLink(linkOpen.target);
            closeLinkFrom({ backToWords: true });
          }}
          onPick={pick}
          onResize={growLink}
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

/**
 * Whether typed line `line` (from 0) can link to a recipe: any line but a heading; a blank one
 * gets the recipe's name when it's picked (owner's choice 2026-12-07).
 */
function linkableLine(view: EditorView, kind: EditorKind, line: number) {
  if (line + 1 > view.state.doc.lines) return false;
  const info = lineInfo(view.state.doc.line(line + 1).text, kind);
  return !headingAt(view.state, line, info);
}
