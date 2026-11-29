import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  findClusterBreak,
  MapMode,
  RangeSet,
  RangeValue,
  StateEffect,
  StateField,
  type ChangeSpec,
  type Extension,
  type Range,
  type Transaction,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  ViewPlugin,
  WidgetType,
  gutter,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import type { ListKind } from "../../../shared/recipeLines";
import { moveLine } from "../editing";
import {
  LineCache,
  blankRuns,
  condenseBlankLines,
  minimalChange,
  nextNumber,
  stepNumbers,
  timeFinished,
  type LineInfo,
} from "./lineLooks";

/**
 * The Ingredients and Directions box on CodeMirror (U28, owner's choices 2026-11-29): the words
 * stay plain text and everything Fennl shows is drawn over them, so nothing it draws changes a
 * letter. Undo and Redo belong to the caller (the editor's session saves one change at a time).
 *
 * Phones: nothing drawn in the words changes while the keyboard is still composing a word
 * (Android composes every word); what changed is drawn once the word is finished.
 */

/** A change the caller made (Undo, Redo, Start again): never handed back as typing. */
export const fromCaller = Annotation.define<boolean>();

export interface ListEditorEvents {
  /** The words changed. `apart`: a paste, a drop, a cut or a moved line, an undo step alone. */
  change(text: string, apart: boolean): void;
  undo(): void;
  redo(): void;
  /** The Heading button or Ctrl+B / ⌘B made typed line `line` (from 0) a heading or plain. */
  heading(line: number, heading: boolean): void;
  /** Where the cursor is: its typed line, whether that's blank, a heading; and its gaps note. */
  cursor(state: CursorState): void;
  /** A line's "?" was pressed. */
  question(line: number, button: HTMLElement): void;
  /** Alt+↑ / Alt+↓ moved the line. */
  moved(up: boolean): void;
}

export interface CursorState {
  line: number;
  blank: boolean;
  heading: boolean;
  focused: boolean;
  /** The line's words and gaps when it's shown under the box (back on a line Fennl can't read). */
  note: { line: number; text: string; info: LineInfo } | null;
}

// ---------------------------------------------------------------------------------------------
// Whether the box has the cursor (blank lines fold into one gap when it hasn't)
// ---------------------------------------------------------------------------------------------

const setFocus = StateEffect.define<boolean>();

const focusField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFocus)) value = e.value;
    return value;
  },
});

// ---------------------------------------------------------------------------------------------
// Heading choices made with the Heading button (they follow their line as lines move)
// ---------------------------------------------------------------------------------------------

class HandMark extends RangeValue {
  constructor(readonly heading: boolean) {
    super();
  }
  // After text typed at the line's start, so Enter there takes the choice down with the words.
  override startSide = 1;
  override mapMode = MapMode.TrackDel;
  override eq(other: RangeValue) {
    return other instanceof HandMark && other.heading === this.heading;
  }
}

const setHand = StateEffect.define<RangeSet<HandMark>>();

const handField = StateField.define<RangeSet<HandMark>>({
  create: () => RangeSet.empty,
  update(value, tr) {
    value = value.map(tr.changes);
    for (const e of tr.effects) if (e.is(setHand)) value = e.value;
    return value;
  },
});

/** The heading choices by line number (from 1). */
function handLines(state: EditorState): Map<number, boolean> {
  const out = new Map<number, boolean>();
  state.field(handField).between(0, state.doc.length, (from, _to, mark) => {
    out.set(state.doc.lineAt(from).number, mark.heading);
  });
  return out;
}

/** Heading choices from the caller's typed line numbers (from 0). */
export function handSet(state: EditorState, choices: ReadonlyMap<number, boolean>) {
  const marks: Range<HandMark>[] = [];
  for (const [line, heading] of choices) {
    if (line + 1 > state.doc.lines) continue;
    marks.push(new HandMark(heading).range(state.doc.line(line + 1).from));
  }
  return RangeSet.of(marks, true);
}

/** Whether the editor's heading choices are the caller's. */
export function sameChoices(state: EditorState, choices: ReadonlyMap<number, boolean>): boolean {
  const mine = handLines(state);
  if (mine.size !== choices.size) return false;
  for (const [line, heading] of choices) if (mine.get(line + 1) !== heading) return false;
  return true;
}

export const replaceChoices = (choices: RangeSet<HandMark>) => setHand.of(choices);

// ---------------------------------------------------------------------------------------------
// The line being typed on: no underline or "?" there yet, and a heading's space waits
// ---------------------------------------------------------------------------------------------

interface Typing {
  /** Somewhere in the line (mapped as it's typed). */
  at: number;
  /** The line had its heading space before typing on it started, so it keeps it. */
  spaced: boolean;
}

function lineLooks(state: EditorState, cache: LineCache, n: number) {
  const line = state.doc.line(n);
  const info = cache.get(line.text);
  const hand = handLines(state).get(n);
  const heading = !info.blank && (hand ?? info.heading);
  return { line, info, heading };
}

function spacedHeading(state: EditorState, cache: LineCache, n: number) {
  if (n <= 1) return false;
  const { heading } = lineLooks(state, cache, n);
  return heading && !cache.get(state.doc.line(n - 1).text).blank;
}

function typingField(cache: LineCache) {
  return StateField.define<Typing | null>({
    create: () => null,
    update(value, tr) {
      if (tr.effects.some((e) => e.is(setFocus))) value = null;
      const typed =
        tr.docChanged &&
        !tr.annotation(fromCaller) &&
        !tr.isUserEvent("input.paste") &&
        !tr.isUserEvent("input.drop") &&
        !tr.isUserEvent("move") &&
        !tr.isUserEvent("delete.cut");
      const head = tr.state.selection.main.head;
      const lineNow = tr.state.doc.lineAt(head).number;
      if (value) {
        const at = tr.changes.mapPos(value.at, 1, MapMode.TrackDel);
        value = at === null ? null : { ...value, at };
      }
      if (value && tr.state.doc.lineAt(value.at).number !== lineNow) value = null;
      if (typed && !value) {
        const before = tr.startState.selection.main.head;
        const n = tr.startState.doc.lineAt(before).number;
        const spaced = spacedHeading(tr.startState, cache, n);
        value = { at: head, spaced };
      }
      return value;
    },
  });
}

// ---------------------------------------------------------------------------------------------
// Blank lines: one half-line gap while the cursor is elsewhere
// ---------------------------------------------------------------------------------------------

const gapLine = Decoration.line({ class: "cm-le-gap" });
const hidden = Decoration.replace({});

function foldedGaps(state: EditorState, cache: LineCache): DecorationSet {
  if (state.field(focusField)) return Decoration.none;
  const doc = state.doc;
  const blank: boolean[] = [];
  for (let n = 1; n <= doc.lines; n++) blank.push(cache.get(doc.line(n).text).blank);
  const decos: Range<Decoration>[] = [];
  for (const run of blankRuns(blank)) {
    const first = doc.line(run.first + 1);
    decos.push(gapLine.range(first.from));
    // The rest of the run, line breaks and all, hidden (the text stays: nothing is deleted).
    if (run.last > run.first) decos.push(hidden.range(first.to, doc.line(run.last + 1).to));
  }
  return Decoration.set(decos, true);
}

function gapField(cache: LineCache) {
  return StateField.define<DecorationSet>({
    create: (state) => foldedGaps(state, cache),
    update(value, tr) {
      if (tr.docChanged || tr.effects.some((e) => e.is(setFocus))) {
        return foldedGaps(tr.state, cache);
      }
      return value;
    },
    provide: (field) => [
      EditorView.decorations.from(field),
      EditorView.atomicRanges.of((view) => view.state.field(field)),
    ],
  });
}

/*
 * Blank lines open out to full height once the box has the cursor. A tap or click into the box
 * waits until the finger or button is lifted (so a press, a long-press or a drag picks the words
 * it started on, not ones the opening moved there), and the line it ended on stays where it was
 * on the screen: the page scrolls by however far the opening moved it.
 */
function unfolding() {
  return ViewPlugin.fromClass(
    class {
      /** A press that began while the box was folded, and where the pointer is. */
      held = false;
      pointer: { x: number; y: number; at: number } | null = null;
      constructor(readonly view: EditorView) {
        view.dom.addEventListener("pointerdown", this.down, true);
        document.addEventListener("pointerup", this.up, true);
        document.addEventListener("pointercancel", this.up, true);
      }
      down = (e: PointerEvent) => {
        if (this.view.state.field(focusField)) return;
        this.held = true;
        this.pointer = { x: e.clientX, y: e.clientY, at: Date.now() };
      };
      up = (e: PointerEvent) => {
        if (!this.held) return;
        this.held = false;
        this.pointer = { x: e.clientX, y: e.clientY, at: Date.now() };
        this.soon();
      };
      soon() {
        queueMicrotask(() => this.open());
      }
      update(u: ViewUpdate) {
        // Typing means the press is over, even if its lifting never arrived.
        if (u.docChanged) this.held = false;
        if (this.held || u.state.field(focusField) || !u.view.hasFocus) return;
        if (u.focusChanged || u.docChanged || u.selectionSet) this.soon();
      }
      open() {
        const view = this.view;
        if (this.held || !view.hasFocus || view.state.field(focusField)) return;
        const recent = this.pointer && Date.now() - this.pointer.at < 1000 ? this.pointer : null;
        const at =
          (recent && view.posAtCoords({ x: recent.x, y: recent.y })) ??
          view.state.selection.main.head;
        const before = view.coordsAtPos(at)?.top;
        view.dispatch({ effects: setFocus.of(true) });
        const after = view.coordsAtPos(at)?.top;
        if (before !== undefined && after !== undefined && after !== before) {
          scrollParent(view.dom).scrollBy({ top: after - before, behavior: "instant" });
        }
      }
      destroy() {
        this.view.dom.removeEventListener("pointerdown", this.down, true);
        document.removeEventListener("pointerup", this.up, true);
        document.removeEventListener("pointercancel", this.up, true);
      }
    },
  );
}

/** What scrolls the box: the nearest scrolling box around it, else the page. */
function scrollParent(el: HTMLElement): Element {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (/(auto|scroll)/u.test(overflowY) && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

// ---------------------------------------------------------------------------------------------
// Margin link marks (lines that link to a recipe), from the caller
// ---------------------------------------------------------------------------------------------

const setLinks = StateEffect.define<readonly number[]>();
const linksField = StateField.define<readonly number[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setLinks)) value = e.value;
    return value;
  },
});
export const replaceLinks = (lines: readonly number[]) => setLinks.of(lines);
export const linksNow = (state: EditorState) => state.field(linksField);

// ---------------------------------------------------------------------------------------------
// The look of each line: headings, times, what Fennl can't read, the "?"
// ---------------------------------------------------------------------------------------------

/** Composing started with nothing typed for this long: drawn as if it had ended. */
const STUCK_MS = 1000;

/** Draw what changed during a composition, once it's finished. */
const redraw = StateEffect.define<null>();

const headingLine = Decoration.line({ class: "cm-le-heading" });
const headingSpaced = Decoration.line({ class: "cm-le-heading cm-le-spaced" });
const timeMark = Decoration.mark({ class: "cm-le-time" });
const unsureMark = Decoration.mark({ class: "cm-le-unsure" });

class QuestionWidget extends WidgetType {
  constructor(
    readonly key: string,
    readonly events: { current: ListEditorEvents },
  ) {
    super();
  }
  override eq(other: QuestionWidget) {
    return other.key === this.key;
  }
  toDOM(view: EditorView) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-le-q";
    button.setAttribute("aria-label", "What Fennl couldn't read");
    button.tabIndex = -1;
    button.textContent = "?";
    // Never moves the cursor or brings up the keyboard: only the note opens.
    const hold = (e: Event) => e.preventDefault();
    button.addEventListener("pointerdown", hold);
    button.addEventListener("mousedown", hold);
    button.addEventListener("click", (e) => {
      e.preventDefault();
      const line = view.state.doc.lineAt(view.posAtDOM(button)).number - 1;
      this.events.current.question(line, button);
    });
    return button;
  }
  override ignoreEvent() {
    return true;
  }
}

export interface Looks {
  /** Each line's look, by line number - 1. */
  infos: LineInfo[];
  headings: boolean[];
  numbers: (number | null)[];
  cursorLine: number;
  focused: boolean;
  typingLine: number | null;
}

function looksPlugin(
  cache: LineCache,
  typing: StateField<Typing | null>,
  events: { current: ListEditorEvents },
) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none;
      looks!: Looks;
      waiting = false;
      lastCursor = "";
      timer: ReturnType<typeof setTimeout> | null = null;
      /** When the word being composed last changed (or composing began). */
      composedAt = 0;
      /** A composition stuck open was drawn past once. */
      stuckDrawn = false;
      constructor(view: EditorView) {
        this.build(view, null);
      }
      /**
       * Draws what waited once the word is finished. Composition doesn't always end with an
       * event or a change CodeMirror reports (Android, or a word committed as it was composed),
       * so this looks every 50 ms while it's going on.
       */
      watch(view: EditorView) {
        this.timer = setTimeout(() => {
          this.timer = null;
          if (!(view.composing || view.compositionStarted)) {
            view.dispatch({ effects: redraw.of(null) });
            return;
          }
          if (this.stuck(view) && !this.stuckDrawn) {
            this.stuckDrawn = true;
            view.dispatch({ effects: redraw.of(null) });
          }
          this.watch(view);
        }, 50);
      }
      /** Composing was started but nothing has come of it for a while (Android's EditContext). */
      stuck(view: EditorView) {
        return !view.composing && Date.now() - this.composedAt > STUCK_MS;
      }
      destroy() {
        if (this.timer) clearTimeout(this.timer);
      }
      update(u: ViewUpdate) {
        const composing = u.view.composing || u.view.compositionStarted;
        const mapped = this.decorations.map(u.changes);
        if (composing) {
          if (!this.waiting) {
            this.waiting = true;
            this.composedAt = Date.now();
            this.stuckDrawn = false;
            this.watch(u.view);
          } else if (u.docChanged) {
            this.composedAt = Date.now();
            this.stuckDrawn = false;
          }
        }
        const asked = u.transactions.some((t) => t.effects.some((e) => e.is(redraw)));
        if (!(
          (this.waiting && !composing) ||
          asked ||
          u.docChanged ||
          u.selectionSet ||
          u.focusChanged ||
          u.transactions.some((t) => t.effects.length > 0) ||
          u.startState.field(typing) !== u.state.field(typing)
        )) {
          this.decorations = mapped;
          return;
        }
        // While a word is being composed (phone keyboards), what's drawn on its line only moves
        // with the text, and is worked out again once the word is finished; everything else,
        // and where the cursor is, is worked out as always.
        const frozen = composing && !this.stuck(u.view) ? mapped : null;
        if (!composing) this.waiting = false;
        this.build(u.view, frozen);
      }
      build(view: EditorView, frozen: DecorationSet | null) {
        const state = view.state;
        const doc = state.doc;
        const focused = state.field(focusField);
        const hand = handLines(state);
        const head = state.selection.main.head;
        const cursorLine = doc.lineAt(head).number;
        const typed = state.field(typing);
        const typingLine = typed ? doc.lineAt(typed.at).number : null;
        const infos: LineInfo[] = [];
        const headings: boolean[] = [];
        // The line with the word being composed keeps what it had.
        const kept: Range<Decoration>[] = [];
        if (frozen) {
          const line = doc.line(cursorLine);
          frozen.between(line.from, line.to, (from, to, value) => {
            kept.push(value.range(from, to));
          });
        }
        const keptHeading = kept.some((d) => d.value === headingLine || d.value === headingSpaced);
        for (let n = 1; n <= doc.lines; n++) {
          const info = cache.get(doc.line(n).text);
          infos.push(info);
          headings.push(
            frozen && n === cursorLine ? keptHeading : !info.blank && (hand.get(n) ?? info.heading),
          );
        }
        const numbers = stepNumbers(infos.map((info, i) => ({ ...info, heading: !!headings[i] })));
        const decos: Range<Decoration>[] = [...kept];
        for (let n = 1; n <= doc.lines; n++) {
          const info = infos[n - 1];
          if (!info || info.blank || (frozen && n === cursorLine)) continue;
          const line = doc.line(n);
          const here = focused && n === cursorLine;
          const typingHere = focused && n === typingLine;
          if (headings[n - 1]) {
            const spaced =
              n > 1 && infos[n - 2]?.blank === false && (!typingHere || (typed?.spaced ?? false));
            decos.push((spaced ? headingSpaced : headingLine).range(line.from));
            continue;
          }
          for (const t of info.times) {
            if (!timeFinished(line.text, t, here ? head - line.from : null)) continue;
            decos.push(timeMark.range(line.from + t[0], line.from + t[1]));
          }
          if (info.gaps.length === 0 || typingHere) continue;
          for (const g of info.gaps) {
            decos.push(unsureMark.range(line.from + g.start, line.from + g.end));
          }
          if (!here) {
            const key = `${n}:${line.text}`;
            decos.push(
              Decoration.widget({ widget: new QuestionWidget(key, events), side: 1 }).range(
                line.to,
              ),
            );
          }
        }
        this.decorations = Decoration.set(decos, true);
        this.looks = { infos, headings, numbers, cursorLine, focused, typingLine };

        const info = infos[cursorLine - 1] ?? cache.get("");
        const noteShown =
          focused && cursorLine !== typingLine && !headings[cursorLine - 1] && info.gaps.length > 0;
        const cursor: CursorState = {
          line: cursorLine - 1,
          blank: info.blank,
          // From the words as they are now, even mid-word, so the Heading button follows them.
          heading: !info.blank && (hand.get(cursorLine) ?? info.heading),
          focused,
          note: noteShown ? { line: cursorLine - 1, text: doc.line(cursorLine).text, info } : null,
        };
        const key = JSON.stringify([
          cursor.line,
          cursor.blank,
          cursor.heading,
          focused,
          cursor.note?.text ?? null,
        ]);
        if (key !== this.lastCursor) {
          this.lastCursor = key;
          // Told after CodeMirror's update has finished, so the caller may change things.
          queueMicrotask(() => events.current.cursor(cursor));
        }
      }
    },
    { decorations: (v) => v.decorations },
  );
}

// ---------------------------------------------------------------------------------------------
// The margin: step numbers (Directions) and link marks
// ---------------------------------------------------------------------------------------------

const LINK_PATH =
  "M6.5 9.5a3 3 0 0 0 4.24 0l2.12-2.12a3 3 0 0 0-4.24-4.24l-.7.7M9.5 6.5a3 3 0 0 0-4.24 0L3.14 8.62a3 3 0 0 0 4.24 4.24l.7-.7";

class MarginMark extends GutterMarker {
  constructor(
    readonly number: number | null,
    readonly faint: boolean,
    readonly link: boolean,
  ) {
    super();
  }
  override eq(other: MarginMark) {
    return other.number === this.number && other.faint === this.faint && other.link === this.link;
  }
  override toDOM() {
    const wrap = document.createElement("span");
    wrap.className = "cm-le-mark";
    wrap.setAttribute("aria-hidden", "true");
    if (this.link) {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 16 16");
      svg.setAttribute("class", "cm-le-link");
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", LINK_PATH);
      svg.appendChild(path);
      wrap.appendChild(svg);
    }
    if (this.number !== null) {
      const n = document.createElement("span");
      n.className = this.faint ? "cm-le-num cm-le-faint" : "cm-le-num";
      n.textContent = String(this.number);
      wrap.appendChild(n);
    }
    return wrap;
  }
}

function margin(kind: ListKind, plugin: ViewPlugin<{ looks: Looks }>) {
  return gutter({
    class: "cm-le-margin",
    lineMarker(view, block) {
      const looks = view.plugin(plugin)?.looks;
      if (!looks) return null;
      const n = view.state.doc.lineAt(block.from).number;
      const link = view.state.field(linksField).includes(n - 1);
      let number: number | null = null;
      let faint = false;
      if (kind === "directions") {
        number = looks.numbers[n - 1] ?? null;
        // An empty step line being typed on shows the number it will take, faintly.
        if (
          number === null &&
          looks.focused &&
          n === looks.cursorLine &&
          looks.infos[n - 1]?.blank
        ) {
          number = nextNumber(looks.numbers, n - 2);
          faint = true;
        }
      }
      return number === null && !link ? null : new MarginMark(number, faint, link);
    },
    lineMarkerChange: () => true,
    initialSpacer: () => new MarginMark(kind === "directions" ? 88 : null, false, true),
  });
}

// ---------------------------------------------------------------------------------------------
// Pasting: several blank lines in a row become one, in the same change (one Undo step)
// ---------------------------------------------------------------------------------------------

const pasteGaps = EditorState.transactionFilter.of((tr: Transaction) => {
  if (!tr.docChanged || !(tr.isUserEvent("input.paste") || tr.isUserEvent("input.drop"))) {
    return tr;
  }
  const doc = tr.newDoc;
  // The lines the pasted words landed on. Only a paste of several lines can make a run of blank
  // lines, and only a run reaching into those lines is the paste's: blank lines typed elsewhere
  // are left alone.
  let lo = doc.length;
  let hi = 0;
  let lines = false;
  tr.changes.iterChanges((_fa, _ta, fromB, toB, inserted) => {
    if (inserted.lines < 2) return;
    lines = true;
    lo = Math.min(lo, fromB);
    hi = Math.max(hi, toB);
  });
  if (!lines) return tr;
  const blank = (n: number) => doc.line(n).text.trim() === "";
  const extra: ChangeSpec[] = [];
  const first = doc.lineAt(lo).number;
  const last = doc.lineAt(hi).number;
  for (let n = first; n <= last; n++) {
    if (!blank(n)) continue;
    // A run touching the pasted lines may reach beyond them: follow it out both ways.
    let start = n;
    while (start > 1 && blank(start - 1)) start--;
    let end = n;
    while (end < doc.lines && blank(end + 1)) end++;
    // Keep the run's first blank line; the others go, with the line breaks before them.
    if (end > start) extra.push({ from: doc.line(start).to, to: doc.line(end).to });
    n = end;
  }
  if (extra.length === 0) return tr;
  return [tr, { changes: extra, sequential: true }];
});

// ---------------------------------------------------------------------------------------------
// Heading toggle and line moves
// ---------------------------------------------------------------------------------------------

function toggleHeadingIn(
  view: EditorView,
  cache: LineCache,
  events: { current: ListEditorEvents },
): boolean {
  const state = view.state;
  const line = state.doc.lineAt(state.selection.main.head);
  const { info, heading } = lineLooks(state, cache, line.number);
  if (info.blank) return false;
  const marks: Range<HandMark>[] = [];
  state.field(handField).between(0, state.doc.length, (from, _to, mark) => {
    if (state.doc.lineAt(from).number !== line.number) marks.push(mark.range(from));
  });
  marks.push(new HandMark(!heading).range(line.from));
  view.dispatch({ effects: setHand.of(RangeSet.of(marks, true)) });
  events.current.heading(line.number - 1, !heading);
  return true;
}

function moveIn(view: EditorView, up: boolean, events: { current: ListEditorEvents }) {
  const old = view.state.doc.toString();
  const result = moveLine(old, view.state.selection.main.head, up ? -1 : 1);
  if (!result) return true;
  view.dispatch({
    changes: minimalChange(old, result.text),
    selection: { anchor: result.cursor },
    userEvent: "move.line",
    scrollIntoView: true,
  });
  events.current.moved(up);
  return true;
}

// ---------------------------------------------------------------------------------------------
// Enter and Backspace
// ---------------------------------------------------------------------------------------------

/*
 * Android's keyboards often send Enter and Backspace as key presses CodeMirror can't leave to
 * the browser, so it plays them through the key bindings instead; with no bindings of their own
 * (Fennl leaves out CodeMirror's command package, whose history would compete with the
 * session's Undo), they would do nothing there. These two are all it needs.
 */

function newLine(view: EditorView): boolean {
  view.dispatch(view.state.replaceSelection("\n"), {
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
}

function deleteBackward(view: EditorView): boolean {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    if (!range.empty) {
      return {
        changes: { from: range.from, to: range.to },
        range: EditorSelection.cursor(range.from),
      };
    }
    if (range.head === 0) return { range };
    const line = state.doc.lineAt(range.head);
    const from =
      range.head === line.from
        ? range.head - 1
        : line.from + findClusterBreak(line.text, range.head - line.from, false);
    return { changes: { from, to: range.head }, range: EditorSelection.cursor(from) };
  });
  if (changes.changes.empty) return true;
  view.dispatch(state.update(changes, { scrollIntoView: true, userEvent: "delete.backward" }));
  return true;
}

// ---------------------------------------------------------------------------------------------
// All of it
// ---------------------------------------------------------------------------------------------

export interface ListEditorSetup {
  kind: ListKind;
  label: string;
  describedBy?: string | undefined;
  /** False while editing is paused (a save that can't go through): the words can't change. */
  editable?: boolean;
  events: { current: ListEditorEvents };
}

/** What screen readers and phone keyboards are told about the box (changed in place). */
const attributesSlot = new Compartment();
/** Whether the words can be changed (changed in place). */
const editableSlot = new Compartment();

function attributes(label: string, describedBy: string | undefined): Extension {
  return EditorView.contentAttributes.of({
    spellcheck: "true",
    autocorrect: "on",
    autocapitalize: "sentences",
    "aria-label": label,
    ...(describedBy ? { "aria-describedby": describedBy } : {}),
    "aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown Control+B Meta+B",
  });
}

const editing = (editable: boolean): Extension => [
  EditorView.editable.of(editable),
  EditorState.readOnly.of(!editable),
];

/** The change that gives an editor made by `listEditorExtensions` a new label or description. */
export const setAttributes = (label: string, describedBy: string | undefined) =>
  attributesSlot.reconfigure(attributes(label, describedBy));

/** The change that pauses editing, or lets it go on. */
export const setEditable = (editable: boolean) => editableSlot.reconfigure(editing(editable));

/** A key that changes the words does nothing while editing is paused. */
const unlessPaused =
  (run: (view: EditorView) => boolean) =>
  (view: EditorView): boolean =>
    view.state.readOnly ? true : run(view);

export function listEditorExtensions({
  kind,
  label,
  describedBy,
  editable = true,
  events,
}: ListEditorSetup): {
  extensions: Extension[];
  toggleHeading: (view: EditorView) => boolean;
} {
  const cache = new LineCache(kind);
  const typing = typingField(cache);
  const plugin = looksPlugin(cache, typing, events);
  const toggleHeading = unlessPaused((view: EditorView) => toggleHeadingIn(view, cache, events));
  const extensions: Extension[] = [
    EditorView.lineWrapping,
    attributesSlot.of(attributes(label, describedBy)),
    editableSlot.of(editing(editable)),
    focusField,
    // Leaving folds the blank lines at once; coming in opens them out (unfolding).
    EditorView.focusChangeEffect.of((_state, focusing) => (focusing ? null : setFocus.of(false))),
    unfolding(),
    handField,
    linksField,
    typing,
    gapField(cache),
    plugin,
    margin(kind, plugin),
    pasteGaps,
    EditorView.clipboardInputFilter.of((text) => condenseBlankLines(text)),
    keymap.of([
      { key: "Enter", run: unlessPaused(newLine) },
      { key: "Backspace", run: unlessPaused(deleteBackward) },
      {
        key: "Mod-z",
        run: unlessPaused(() => (events.current.undo(), true)),
        preventDefault: true,
      },
      {
        key: "Mod-y",
        run: unlessPaused(() => (events.current.redo(), true)),
        preventDefault: true,
      },
      {
        key: "Mod-Shift-z",
        run: unlessPaused(() => (events.current.redo(), true)),
        preventDefault: true,
      },
      { key: "Mod-b", run: toggleHeading, preventDefault: true },
      {
        key: "Alt-ArrowUp",
        run: unlessPaused((view) => moveIn(view, true, events)),
        preventDefault: true,
      },
      {
        key: "Alt-ArrowDown",
        run: unlessPaused((view) => moveIn(view, false, events)),
        preventDefault: true,
      },
    ]),
    EditorView.domEventHandlers({
      beforeinput(e, view) {
        if (e.inputType !== "historyUndo" && e.inputType !== "historyRedo") return false;
        e.preventDefault();
        if (view.state.readOnly) return true;
        if (e.inputType === "historyUndo") events.current.undo();
        else events.current.redo();
        return true;
      },
    }),
    EditorView.updateListener.of((u) => {
      if (!u.docChanged || u.transactions.some((t) => t.annotation(fromCaller))) return;
      const apart = u.transactions.some(
        (t) =>
          t.isUserEvent("input.paste") ||
          t.isUserEvent("input.drop") ||
          t.isUserEvent("move") ||
          t.isUserEvent("delete.cut"),
      );
      events.current.change(u.state.doc.toString(), apart);
    }),
  ];
  return { extensions, toggleHeading };
}
