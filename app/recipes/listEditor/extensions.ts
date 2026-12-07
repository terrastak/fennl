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
  type ChangeSet,
  type ChangeSpec,
  type Extension,
  type Range,
  type Text,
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
  placeholder as placeholderText,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { toggleNoteHeading } from "../../../shared/noteLines";
import { moveLine } from "../editing";
import {
  LineCache,
  condenseBlankLines,
  minimalChange,
  nextNumber,
  onlyLinked,
  stepNumbers,
  timeFinished,
  type EditorKind,
  type LineInfo,
  type WordSpan,
} from "./lineLooks";

/**
 * The Ingredients and Directions box on CodeMirror (U28, owner's choices 2026-11-29): the words
 * stay plain text and everything Fennl shows is drawn over them, so nothing it draws changes a
 * letter, and nothing it draws moves a line (owner's choices 2026-11-29): blank lines are as tall
 * as any other, headings have no space above them, and the "?" keeps its place while hidden.
 * Undo and Redo belong to the caller (the editor's session saves one change at a time).
 *
 * Phones: nothing drawn in the words changes while the keyboard is still composing a word
 * (Android composes every word); what changed is drawn once the word is finished.
 */

/** A change the caller made (Undo, Redo, Start again): never handed back as typing. */
export const fromCaller = Annotation.define<boolean>();

export interface ListEditorEvents {
  /**
   * The words changed. `apart`: a paste, a drop, a cut or a moved line, an undo step alone.
   * `spans`: the linked words as they are after the change (U49).
   */
  change(text: string, apart: boolean, spans: WordSpan[]): void;
  undo(): void;
  redo(): void;
  /** The Heading button or Ctrl+B / ⌘B made typed line `line` (from 0) a heading or plain. */
  heading(line: number, heading: boolean): void;
  /** Where the cursor is: its typed line, whether that's blank, a heading; and its gaps note. */
  cursor(state: CursorState): void;
  /** A line's "?" was pressed, or Alt+/ on its line (`byKey`). */
  question(line: number, button: HTMLElement, byKey: boolean): void;
  /** Alt+↑ / Alt+↓ moved the line. */
  moved(up: boolean): void;
  /** Words linked, their link changed or unlinked with no change to the words (U49). */
  wordLinks(spans: WordSpan[]): void;
  /** ⌘K / Ctrl+K: link the selected words, or the cursor's link (U49). */
  linkKey(): boolean;
  /** An empty line's faint Heading or Link a recipe button (U49). */
  emptyTool(tool: "heading" | "link", line: number): void;
  /** A right-click in the words (U49): true when the box's own menu opened. */
  contextMenu(event: MouseEvent): boolean;
  /** The selection, the focus or the words changed (the toolbar and the link card follow). */
  selection(): void;
  /** Escape with nothing floating open: true when the caller did something with it. */
  escape(): boolean;
  /** Ctrl+Enter or ⌘Enter: true when the caller did something with it (the note card saves). */
  submit(): boolean;
}

export interface CursorState {
  line: number;
  blank: boolean;
  heading: boolean;
  focused: boolean;
  /** On a line Fennl can't read (not while typing there): its words and gaps, read out. */
  note: { line: number; text: string; info: LineInfo } | null;
}

// ---------------------------------------------------------------------------------------------
// Whether the box has the cursor
// ---------------------------------------------------------------------------------------------

const setFocus = StateEffect.define<boolean>();

const focusField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFocus)) value = e.value;
    return value;
  },
  provide: () => EditorView.focusChangeEffect.of((_state, focusing) => setFocus.of(focusing)),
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

/**
 * Whether new line `line` holds only words this change put there (its words before were none):
 * the first letters typed on a blank line, however the change was written down.
 */
function allNew(changes: ChangeSet, before: Text, line: { from: number; to: number }): boolean {
  const back = changes.invert(before);
  const a = back.mapPos(line.from, -1);
  const b = back.mapPos(line.to, 1);
  return before.sliceString(Math.min(a, b), Math.max(a, b)).replace(/\n/g, "").trim() === "";
}

const handField = StateField.define<RangeSet<HandMark>>({
  create: () => RangeSet.empty,
  update(value, tr) {
    // A heading chosen on a blank line follows the words first typed there, however the change
    // was written down (typing on an empty line can replace the line break before it); never the
    // line above when the blank line is taken away.
    const blank: { from: number; mark: HandMark }[] = [];
    if (tr.docChanged) {
      value.between(0, tr.startState.doc.length, (from, _to, mark) => {
        if (tr.startState.doc.lineAt(from).text.trim() === "") blank.push({ from, mark });
      });
    }
    value = value.map(tr.changes);
    if (blank.length > 0) {
      const marked = new Set<number>();
      value.between(0, tr.state.doc.length, (from) => {
        marked.add(tr.state.doc.lineAt(from).number);
      });
      const add: Range<HandMark>[] = [];
      for (const { from, mark } of blank) {
        const line = tr.state.doc.lineAt(tr.changes.mapPos(from, 1));
        if (marked.has(line.number) || !allNew(tr.changes, tr.startState.doc, line)) continue;
        marked.add(line.number);
        add.push(mark.range(line.from));
      }
      if (add.length > 0) value = value.update({ add, sort: true });
    }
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
  const marks: Range<HandMark>[] = blankHeadings(state);
  for (const [line, heading] of choices) {
    if (line + 1 > state.doc.lines) continue;
    marks.push(new HandMark(heading).range(state.doc.line(line + 1).from));
  }
  return RangeSet.of(marks, true);
}

/**
 * Headings chosen on blank lines (owner's request 2026-12-07: a line made a heading before
 * anything is typed): kept by the box alone, as the caller only knows lines with words, until
 * words are typed there; a line still blank when the recipe is saved is dropped, heading and all.
 */
function blankHeadings(state: EditorState): Range<HandMark>[] {
  const out: Range<HandMark>[] = [];
  state.field(handField).between(0, state.doc.length, (from, _to, mark) => {
    if (mark.heading && state.doc.lineAt(from).text.trim() === "") out.push(mark.range(from));
  });
  return out;
}

/** Whether the editor's heading choices are the caller's (blank lines aside: only the box's). */
export function sameChoices(state: EditorState, choices: ReadonlyMap<number, boolean>): boolean {
  const mine = handLines(state);
  for (const [n] of mine) if (state.doc.line(n).text.trim() === "") mine.delete(n);
  if (mine.size !== choices.size) return false;
  for (const [line, heading] of choices) if (mine.get(line + 1) !== heading) return false;
  return true;
}

export const replaceChoices = (choices: RangeSet<HandMark>) => setHand.of(choices);

/** Whether typed line `line` (from 0) shows as a heading: the Heading button's choice, else its words. */
export function headingAt(state: EditorState, line: number, info: LineInfo): boolean {
  if (line + 1 > state.doc.lines) return false;
  const hand = handLines(state).get(line + 1);
  // A blank line can be made a heading before anything is typed (owner's request 2026-12-07).
  if (info.blank) return hand === true;
  return hand ?? info.heading;
}

// ---------------------------------------------------------------------------------------------
// The line being typed on: no underline or "?" there until it's left
// ---------------------------------------------------------------------------------------------

/**
 * The line being typed on: somewhere in it (mapped as it's typed), and its words when typing on it
 * began, or null. A line's look as a heading from its words alone waits until it's left (owner's
 * request 2026-12-07: a colon typed mid-line doesn't make it bold, then plain again): until then
 * it looks as it did when typing began.
 */
interface Typing {
  at: number;
  was: string;
}

const typingField = StateField.define<Typing | null>({
  create: () => null,
  update(value, tr) {
    if (tr.effects.some((e) => e.is(setFocus))) value = null;
    const typed =
      tr.docChanged &&
      !tr.annotation(fromCaller) &&
      !tr.isUserEvent("input.paste") &&
      !tr.isUserEvent("input.drop") &&
      !tr.isUserEvent("move") &&
      !tr.isUserEvent("input.fix") &&
      !tr.isUserEvent("input.heading") &&
      !tr.isUserEvent("input.link") &&
      !tr.isUserEvent("delete.cut");
    const head = tr.state.selection.main.head;
    const lineNow = tr.state.doc.lineAt(head).number;
    if (value !== null && tr.docChanged) {
      const at = tr.changes.mapPos(value.at, 1, MapMode.TrackDel);
      value = at === null ? null : at === value.at ? value : { at, was: value.was };
    }
    if (value !== null && tr.state.doc.lineAt(value.at).number !== lineNow) value = null;
    if (typed && value === null) {
      value = { at: head, was: tr.startState.doc.lineAt(tr.startState.selection.main.head).text };
    }
    return value;
  },
});

function lineLooks(state: EditorState, cache: LineCache, n: number) {
  const line = state.doc.line(n);
  const info = cache.get(line.text);
  const hand = handLines(state).get(n);
  const heading = !info.blank && (hand ?? info.heading);
  return { line, info, heading };
}

// ---------------------------------------------------------------------------------------------
// Margin link marks (lines that link to a recipe), from the caller
// ---------------------------------------------------------------------------------------------

/** A linked line's mark: its typed line (from 0) and the linked recipe's title ("" if gone). */
export interface LinkMark {
  line: number;
  title: string;
}

const setLinks = StateEffect.define<readonly LinkMark[]>();
const linksField = StateField.define<readonly LinkMark[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setLinks)) value = e.value;
    return value;
  },
});
export const replaceLinks = (marks: readonly LinkMark[]) => setLinks.of(marks);
export const linksNow = (state: EditorState) => state.field(linksField);

// ---------------------------------------------------------------------------------------------
// Linked words (U49): marks that move with the words as they're typed, from the caller
// ---------------------------------------------------------------------------------------------

/** The caller's linked words (Undo, Redo, the box made): every mark replaced. */
const setWordSpans = StateEffect.define<readonly WordSpan[]>();
/** Words linked (or their link changed) here: `[from, to)` in the box. */
const addWordLink = StateEffect.define<{ from: number; to: number; recipeId: string }>({
  map: (v, changes) => ({
    from: changes.mapPos(v.from, 1),
    to: changes.mapPos(v.to, -1),
    recipeId: v.recipeId,
  }),
});
/** The link on the words at `[from, to)` taken away. */
const removeWordLink = StateEffect.define<{ from: number; to: number }>({
  map: (v, changes) => ({ from: changes.mapPos(v.from, 1), to: changes.mapPos(v.to, -1) }),
});

const wordMark = (recipeId: string) =>
  Decoration.mark({
    class: "cm-le-linked cm-le-word-link",
    attributes: { "data-recipe": recipeId },
    recipeId,
    inclusiveStart: false,
    inclusiveEnd: false,
  });

function spansToMarks(doc: Text, spans: readonly WordSpan[]): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const span of spans) {
    if (span.line + 1 > doc.lines) continue;
    const line = doc.line(span.line + 1);
    const from = line.from + Math.max(0, span.from);
    const to = line.from + Math.min(line.length, span.to);
    if (to > from) ranges.push(wordMark(span.recipeId).range(from, to));
  }
  return Decoration.set(ranges, true);
}

const wordLinksField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let marks = value.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setWordSpans)) marks = spansToMarks(tr.state.doc, e.value);
      else if (e.is(removeWordLink) || e.is(addWordLink)) {
        const { from, to } = e.value;
        marks = marks.update({ filter: (a, b) => b <= from || a >= to });
        if (e.is(addWordLink) && to > from) {
          marks = marks.update({ add: [wordMark(e.value.recipeId).range(from, to)] });
        }
      }
    }
    return marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The linked words, by typed line (a link carried onto the next line by Enter: on each). */
export function wordSpansOf(state: EditorState): WordSpan[] {
  const out: WordSpan[] = [];
  const doc = state.doc;
  state.field(wordLinksField).between(0, doc.length, (from, to, deco) => {
    const recipeId = (deco.spec as { recipeId: string }).recipeId;
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
      const line = doc.line(n);
      const a = Math.max(from, line.from) - line.from;
      const b = Math.min(to, line.to) - line.from;
      if (b > a) out.push({ line: n - 1, from: a, to: b, recipeId });
    }
  });
  return out;
}

/**
 * The linked words at `pos` (touching it at either end; `inside`: only strictly within them, as
 * the cursor must be for their card to show), or null.
 */
export function wordLinkAt(
  state: EditorState,
  pos: number,
  inside = false,
): { from: number; to: number; recipeId: string } | null {
  let found: { from: number; to: number; recipeId: string } | null = null;
  state.field(wordLinksField).between(pos, pos, (from, to, deco) => {
    if (inside ? from < pos && pos < to : from <= pos && pos <= to) {
      found = { from, to, recipeId: (deco.spec as { recipeId: string }).recipeId };
      return false;
    }
    return undefined;
  });
  return found;
}

export const replaceWordSpans = (spans: readonly WordSpan[]) => setWordSpans.of(spans);

/** The lines (from 1) whose words are all linked words. */
function linkOnlyLines(state: EditorState): Set<number> {
  const byLine = new Map<number, [number, number][]>();
  for (const span of wordSpansOf(state)) {
    const n = span.line + 1;
    byLine.set(n, [...(byLine.get(n) ?? []), [span.from, span.to]]);
  }
  const out = new Set<number>();
  for (const [n, ranges] of byLine) if (onlyLinked(state.doc.line(n).text, ranges)) out.add(n);
  return out;
}
export const linkWords = (from: number, to: number, recipeId: string) =>
  addWordLink.of({ from, to, recipeId });
export const unlinkWords = (from: number, to: number) => removeWordLink.of({ from, to });

/** The line the toolbar's Heading would change, shown while the pointer is on it (U49). */
const setPreview = StateEffect.define<number | null>();
const previewLine = Decoration.line({ class: "cm-le-preview" });
const previewField = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setPreview)) value = e.value;
    if (tr.docChanged) value = null;
    return value;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (n) => (view: EditorView) => {
      if (n === null || n > view.state.doc.lines) return Decoration.none;
      return Decoration.set([previewLine.range(view.state.doc.line(n).from)]);
    }),
});
export const previewHeading = (line: number | null) => setPreview.of(line);
export const previewNow = (state: EditorState) => state.field(previewField, false) ?? null;

// ---------------------------------------------------------------------------------------------
// The look of each line: headings, times, what Fennl can't read, the "?"
// ---------------------------------------------------------------------------------------------

/** Composing started with nothing typed for this long: drawn as if it had ended. */
const STUCK_MS = 1000;

/** Draw what changed during a composition, once it's finished. */
const redraw = StateEffect.define<null>();

const headingLine = Decoration.line({ class: "cm-le-heading" });

/** "Heading", faint, on a blank line made a heading, until words are typed there. */
class BlankHeadingHint extends WidgetType {
  override eq() {
    return true;
  }
  toDOM() {
    const hint = document.createElement("span");
    hint.className = "cm-le-heading-hint";
    hint.setAttribute("aria-hidden", "true");
    hint.textContent = "Heading";
    return hint;
  }
  override ignoreEvent() {
    return false;
  }
}
const blankHeadingHint = Decoration.widget({ widget: new BlankHeadingHint(), side: 1 });

/**
 * Faint Heading and Link a recipe buttons on the empty line with the cursor (U49, owner's choices
 * 2026-12-07), gone as soon as something is typed. For a mouse or a finger: keyboards have ⌘B and
 * ⌘K, so they stay out of screen readers' way.
 */
class EmptyLineTools extends WidgetType {
  constructor(
    readonly line: number,
    readonly events: { current: ListEditorEvents },
  ) {
    super();
  }
  override eq(other: EmptyLineTools) {
    return other.line === this.line;
  }
  toDOM() {
    const wrap = document.createElement("span");
    wrap.className = "cm-le-empty-tools";
    wrap.setAttribute("aria-hidden", "true");
    const tool = (name: "heading" | "link", words: string) => {
      const button = document.createElement("button");
      button.type = "button";
      button.tabIndex = -1;
      button.className = "cm-le-empty-tool";
      button.dataset.tool = name;
      // Drawn by the page's styles, so the line's words stay empty (a blank line is a blank line).
      button.dataset.label = words;
      // Never moves the cursor: the box keeps it, and the phone's keyboard stays up.
      const hold = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
      };
      button.addEventListener("pointerdown", hold);
      button.addEventListener("mousedown", hold);
      button.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.events.current.emptyTool(name, this.line);
      });
      return button;
    };
    wrap.append(tool("heading", "Heading"), tool("link", "Link a recipe"));
    return wrap;
  }
  override ignoreEvent() {
    return true;
  }
}
const timeMark = Decoration.mark({ class: "cm-le-time" });
/** A line linked to a recipe: its words underlined like a link (owner's request 2026-12-07). */
const linkedMark = Decoration.mark({ class: "cm-le-linked" });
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
      this.events.current.question(line, button, false);
    });
    return button;
  }
  override ignoreEvent() {
    return true;
  }
}

/** The "?"'s place on the line being typed on: unseen, so the line wraps as it did with it. */
class HeldQuestion extends WidgetType {
  override eq(other: WidgetType) {
    return other instanceof HeldQuestion;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-le-q-held";
    span.setAttribute("aria-hidden", "true");
    return span;
  }
}

const heldQuestion = Decoration.widget({ widget: new HeldQuestion(), side: 1 });

export interface Looks {
  /** Each line's look, by line number - 1. */
  infos: LineInfo[];
  headings: boolean[];
  numbers: (number | null)[];
  cursorLine: number;
  focused: boolean;
  typingLine: number | null;
}

function looksPlugin(cache: LineCache, events: { current: ListEditorEvents }) {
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
          u.startState.field(typingField) !== u.state.field(typingField)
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
        const typed = state.field(typingField);
        const typingLine = typed === null ? null : doc.lineAt(typed.at).number;
        // The line being typed on looks as it did when typing began, unless chosen by hand.
        const typedWas = typed === null ? null : cache.get(typed.was);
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
        const keptHeading = kept.some((d) => d.value === headingLine);
        for (let n = 1; n <= doc.lines; n++) {
          const info = cache.get(doc.line(n).text);
          infos.push(info);
          const byWords =
            n === typingLine && typedWas ? !typedWas.blank && typedWas.heading : info.heading;
          headings.push(
            frozen && n === cursorLine ? keptHeading : !info.blank && (hand.get(n) ?? byWords),
          );
        }
        // A line that's only a link has no number, as a heading (U49).
        const linkOnly = linkOnlyLines(state);
        const numbers = stepNumbers(
          infos.map((info, i) => ({ ...info, heading: !!headings[i] || linkOnly.has(i + 1) })),
        );
        const decos: Range<Decoration>[] = [...kept];
        const linked = new Set(state.field(linksField).map((mark) => mark.line + 1));
        for (let n = 1; n <= doc.lines; n++) {
          const info = infos[n - 1];
          if (info?.blank && hand.get(n) === true) {
            const line = doc.line(n);
            decos.push(headingLine.range(line.from));
            decos.push(blankHeadingHint.range(line.from));
            continue;
          }
          if (info?.blank && focused && n === cursorLine && !state.readOnly) {
            decos.push(
              Decoration.widget({ widget: new EmptyLineTools(n - 1, events), side: 1 }).range(
                doc.line(n).from,
              ),
            );
            continue;
          }
          if (!info || info.blank || (frozen && n === cursorLine)) continue;
          const line = doc.line(n);
          const here = focused && n === cursorLine;
          const typingHere = focused && n === typingLine;
          if (headings[n - 1]) {
            decos.push(headingLine.range(line.from));
            continue;
          }
          if (linked.has(n)) {
            const lead = line.text.length - line.text.trimStart().length;
            const words = line.text.trimEnd().length;
            if (words > lead) decos.push(linkedMark.range(line.from + lead, line.from + words));
          }
          for (const t of info.times) {
            if (!timeFinished(line.text, t, here ? head - line.from : null)) continue;
            decos.push(timeMark.range(line.from + t[0], line.from + t[1]));
          }
          if (info.gaps.length === 0) continue;
          if (!typingHere) {
            for (const g of info.gaps) {
              decos.push(unsureMark.range(line.from + g.start, line.from + g.end));
            }
          }
          if (typingHere) {
            // Its "?" is hidden but keeps its place, so the line never loses a row to it.
            decos.push(heldQuestion.range(line.to));
          } else {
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
          heading: info.blank
            ? hand.get(cursorLine) === true
            : (hand.get(cursorLine) ?? info.heading),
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
// The margin: Directions' step numbers (since U49 a link shows only as its underline)
// ---------------------------------------------------------------------------------------------

class MarginMark extends GutterMarker {
  constructor(
    readonly number: number | null,
    readonly faint: boolean,
  ) {
    super();
  }
  override eq(other: MarginMark) {
    return other.number === this.number && other.faint === this.faint;
  }
  override toDOM() {
    const wrap = document.createElement("span");
    wrap.className = "cm-le-mark";
    if (this.number !== null) {
      const n = document.createElement("span");
      n.className = this.faint ? "cm-le-num cm-le-faint" : "cm-le-num";
      n.textContent = String(this.number);
      wrap.appendChild(n);
    }
    return wrap;
  }
}

function margin(kind: EditorKind, plugin: ViewPlugin<{ looks: Looks }>) {
  return gutter({
    class: "cm-le-margin",
    lineMarker(view, block) {
      const looks = view.plugin(plugin)?.looks;
      if (!looks) return null;
      if (kind !== "directions") return null;
      const n = view.state.doc.lineAt(block.from).number;
      let number = looks.numbers[n - 1] ?? null;
      let faint = false;
      // An empty step line with the cursor shows the number it will take, faintly.
      if (number === null && looks.focused && n === looks.cursorLine && looks.infos[n - 1]?.blank) {
        number = nextNumber(looks.numbers, n - 2);
        faint = true;
      }
      return number === null ? null : new MarginMark(number, faint);
    },
    lineMarkerChange: () => true,
    initialSpacer: () => new MarginMark(kind === "directions" ? 88 : null, false),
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
  const { info, heading: worded } = lineLooks(state, cache, line.number);
  const heading = info.blank ? handLines(state).get(line.number) === true : worded;
  const marks: Range<HandMark>[] = [];
  state.field(handField).between(0, state.doc.length, (from, _to, mark) => {
    if (state.doc.lineAt(from).number !== line.number) marks.push(mark.range(from));
  });
  marks.push(new HandMark(!heading).range(line.from));
  view.dispatch({ effects: setHand.of(RangeSet.of(marks, true)) });
  events.current.heading(line.number - 1, !heading);
  return true;
}

/**
 * The Heading button and Ctrl+B / ⌘B in Notes (U28 part 2): a note is plain text, so a heading is
 * its colon (shared/noteLines.ts): added or taken away as one change, an undo step of its own.
 */
function toggleNoteHeadingIn(view: EditorView): boolean {
  const state = view.state;
  const line = state.doc.lineAt(state.selection.main.head);
  if (line.text.trim() === "") {
    // A heading before anything is typed (owner's request 2026-12-07): its colon, with the
    // cursor before it, so what's typed is the heading; a lone colon is dropped when saved.
    view.dispatch({
      changes: { from: line.from, to: line.to, insert: ":" },
      selection: { anchor: line.from },
      userEvent: "input.heading",
    });
    return true;
  }
  const next = toggleNoteHeading(line.text, 0);
  if (next === line.text) return true;
  const change = minimalChange(line.text, next);
  view.dispatch({
    changes: { from: line.from + change.from, to: line.from + change.to, insert: change.insert },
    userEvent: "input.heading",
  });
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

/**
 * Fennl's suggested change to typed line `line` (from 0): `[from, to)` of the line becomes
 * `insert`, as one change the caller keeps as an undo step of its own (like a paste).
 */
export function applyFix(
  view: EditorView,
  line: number,
  fix: { from: number; to: number; insert: string },
): boolean {
  if (view.state.readOnly || line + 1 > view.state.doc.lines) return false;
  const at = view.state.doc.line(line + 1);
  if (fix.to > at.length) return false;
  // The cursor stays where it was (moved along with the words), so typing carries on there.
  view.dispatch({
    changes: { from: at.from + fix.from, to: at.from + fix.to, insert: fix.insert },
    userEvent: "input.fix",
  });
  return true;
}

/**
 * Alt+/: the note behind the "?" on the cursor's line, for people using a keyboard (the "?" sits
 * in the words, where Tab can't reach it). Nothing to open: the key does what it always does.
 */
function noteHere(view: EditorView, events: { current: ListEditorEvents }): boolean {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  // Just after typing on the line its "?" is held out of sight: the note opens from its place.
  const button = [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-le-q, .cm-le-q-held")].find(
    (b) => view.state.doc.lineAt(view.posAtDOM(b)).number === line.number,
  );
  if (!button) return false;
  events.current.question(line.number - 1, button, true);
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

/** Backspace: the selection, else the letter (a whole emoji) or line break before the cursor. */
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
  kind: EditorKind;
  label: string;
  describedBy?: string | undefined;
  /** False while editing is paused (a save that can't go through): the words can't change. */
  editable?: boolean;
  events: { current: ListEditorEvents };
  /** The most characters the box holds: typing or pasting stops there, as in a text box. */
  maxLength?: number | undefined;
  /** Shown faintly in an empty box. */
  placeholder?: string | undefined;
  /** Whether something floats open over the box (a note, the link menu): Escape is theirs. */
  floating?: () => boolean;
}

/** What screen readers and phone keyboards are told about the box (changed in place). */
const attributesSlot = new Compartment();
/** Whether the words can be changed (changed in place). */
const editableSlot = new Compartment();

function attributes(label: string, describedBy: string | undefined, kind: EditorKind): Extension {
  return EditorView.contentAttributes.of({
    spellcheck: "true",
    autocorrect: "on",
    autocapitalize: "sentences",
    "aria-label": label,
    ...(describedBy ? { "aria-describedby": describedBy } : {}),
    // Notes have no "?", so no Alt+/.
    "aria-keyshortcuts":
      kind === "notes"
        ? "Alt+ArrowUp Alt+ArrowDown Control+B Meta+B"
        : "Alt+ArrowUp Alt+ArrowDown Control+B Meta+B Alt+/",
  });
}

const editing = (editable: boolean): Extension => [
  EditorView.editable.of(editable),
  EditorState.readOnly.of(!editable),
  // Said to screen readers (and seen by tests) while editing is paused.
  editable ? [] : EditorView.contentAttributes.of({ "aria-readonly": "true" }),
];

/** The change that gives an editor made by `listEditorExtensions` a new label or description. */
export const setAttributes = (label: string, describedBy: string | undefined, kind: EditorKind) =>
  attributesSlot.reconfigure(attributes(label, describedBy, kind));

/**
 * Typing past `max` characters is refused, and a paste or drop keeps what fits, as a text box's
 * maxlength does (the caller's own changes never are cut).
 */
function capped(max: number): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.annotation(fromCaller)) return tr;
    const length = tr.newDoc.length;
    if (length <= max || length <= tr.startState.doc.length) return tr;
    if (!(tr.isUserEvent("input.paste") || tr.isUserEvent("input.drop"))) return [];
    const parts: { from: number; to: number; insert: string }[] = [];
    tr.changes.iterChanges((from, to, _fb, _tb, inserted) => {
      parts.push({ from, to, insert: inserted.toString() });
    });
    const part = parts.length === 1 ? parts[0] : undefined;
    const over = length - max;
    if (!part || part.insert.length < over) return [];
    // Never half of a character made of two (an emoji).
    let keep = part.insert.length - over;
    if (keep > 0 && /[\uD800-\uDBFF]/.test(part.insert[keep - 1] ?? "")) keep--;
    const insert = part.insert.slice(0, keep);
    if (insert === "") return [];
    return {
      changes: { from: part.from, to: part.to, insert },
      selection: EditorSelection.cursor(part.from + insert.length),
      userEvent: tr.isUserEvent("input.drop") ? "input.drop" : "input.paste",
      scrollIntoView: true,
    };
  });
}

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
  maxLength,
  placeholder,
  floating = () => false,
}: ListEditorSetup): {
  extensions: Extension[];
  toggleHeading: (view: EditorView) => boolean;
} {
  const cache = new LineCache(kind);
  const plugin = looksPlugin(cache, events);
  const notes = kind === "notes";
  // Notes are plain text: a heading is its colon, added or taken away.
  const toggleHeading = unlessPaused((view: EditorView) =>
    notes ? toggleNoteHeadingIn(view) : toggleHeadingIn(view, cache, events),
  );
  const extensions: Extension[] = [
    EditorView.lineWrapping,
    attributesSlot.of(attributes(label, describedBy, kind)),
    editableSlot.of(editing(editable)),
    focusField,
    handField,
    linksField,
    typingField,
    plugin,
    // Every box has the margin (its room at the words' left); Directions' step numbers in it.
    margin(kind, plugin),
    wordLinksField,
    previewField,
    // In Notes a paste keeps its blank lines (U28, owner's choice B).
    notes
      ? []
      : [pasteGaps, EditorView.clipboardInputFilter.of((text) => condenseBlankLines(text))],
    maxLength !== undefined ? capped(maxLength) : [],
    placeholder
      ? [
          placeholderText(placeholder),
          EditorView.contentAttributes.of({ "aria-placeholder": placeholder }),
        ]
      : [],
    keymap.of([
      // Escape is a floating note's or menu's first (they listen on the page); else the caller's.
      { key: "Escape", run: () => !floating() && events.current.escape() },
      { key: "Mod-Enter", run: () => events.current.submit() },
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
      { key: "Mod-k", run: () => events.current.linkKey(), preventDefault: true },
      { key: "Alt-/", run: (view) => noteHere(view, events) },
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
      contextmenu(e) {
        if (!events.current.contextMenu(e)) return false;
        e.preventDefault();
        return true;
      },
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
      if (u.docChanged || u.selectionSet || u.focusChanged || u.geometryChanged) {
        events.current.selection();
      }
      const caller = u.transactions.some((t) => t.annotation(fromCaller));
      // Words linked or unlinked with no change to the words: an undo step of its own.
      if (
        !u.docChanged &&
        !caller &&
        u.transactions.some((t) => t.effects.some((e) => e.is(addWordLink) || e.is(removeWordLink)))
      ) {
        events.current.wordLinks(wordSpansOf(u.state));
      }
      if (!u.docChanged || caller) return;
      const apart = u.transactions.some(
        (t) =>
          t.isUserEvent("input.paste") ||
          t.isUserEvent("input.drop") ||
          t.isUserEvent("move") ||
          t.isUserEvent("input.fix") ||
          t.isUserEvent("input.heading") ||
          t.isUserEvent("input.link") ||
          t.isUserEvent("delete.cut"),
      );
      events.current.change(u.state.doc.toString(), apart, wordSpansOf(u.state));
      // A heading chosen on a blank line (kept by the box alone) is the caller's once it has
      // words: told after the change, so the caller counts the line.
      if (!notes) {
        u.state.field(handField).between(0, u.state.doc.length, (from, _to, mark) => {
          const line = u.state.doc.lineAt(from);
          if (line.text.trim() === "" || !allNew(u.changes, u.startState.doc, line)) return;
          events.current.heading(line.number - 1, mark.heading);
        });
      }
    }),
  ];
  return { extensions, toggleHeading };
}
