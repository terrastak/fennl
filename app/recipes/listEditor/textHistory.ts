import { carryNoteLinks, setNoteLink, setNoteWordLinks } from "../../../shared/noteLines";
import type { NoteLink } from "../../../shared/recipe";
import type { WordSpan } from "./lineLooks";

/**
 * A note being written in the note card (U28 part 2): its words and links, with Undo and Redo for
 * the box (the recipe editor's boxes use the editor's own session). An undo step is a pause in
 * typing (a second), a paste, a moved line or a heading made on its own, or a link made or taken
 * away. Links follow their lines as the words change (shared/noteLines.ts).
 */

export interface NoteState {
  text: string;
  links: NoteLink[] | null;
}

export interface NoteHistoryState extends NoteState {
  canUndo: boolean;
  canRedo: boolean;
}

export class TextHistory {
  private saved: NoteState;
  private now: NoteState;
  private undos: NoteState[] = [];
  private redos: NoteState[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private snapshot: NoteHistoryState;
  private readonly listeners = new Set<() => void>();

  constructor(
    start: NoteState,
    private readonly pause = 1000,
  ) {
    this.now = this.saved = start;
    this.snapshot = this.make();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  /** What's typed since the last step becomes an undo step. */
  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.now === this.saved) return;
    this.undos.push(this.saved);
    this.redos = [];
    this.saved = this.now;
    this.publish();
  }

  /**
   * Typing: a step a second after it stops. `apart`: a paste or a moved line, a step alone.
   * `spans`: the box's linked words after the change (U49).
   */
  setText(text: string, apart = false, spans?: readonly WordSpan[]) {
    if (text === this.now.text) return;
    if (apart) this.flush();
    const carried = carryNoteLinks(this.now.text, this.now.links, text);
    this.now = { text, links: spans ? setNoteWordLinks(text, carried, spans) : carried };
    if (apart) this.flush();
    else {
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), this.pause);
    }
    this.publish();
  }

  /** A link made, changed or taken away (null) on typed line `line` (from 0): a step alone. */
  setLink(line: number, recipeId: string | null) {
    this.flush();
    const links = setNoteLink(this.now.text, this.now.links, line, recipeId);
    if (JSON.stringify(links) === JSON.stringify(this.now.links)) return;
    this.now = { text: this.now.text, links };
    this.flush();
  }

  /** Words linked, changed or unlinked (U49): the box's linked words now. A step alone. */
  setWordLinks(spans: readonly WordSpan[]) {
    this.flush();
    const links = setNoteWordLinks(this.now.text, this.now.links, spans);
    if (JSON.stringify(links) === JSON.stringify(this.now.links)) return;
    this.now = { text: this.now.text, links };
    this.flush();
  }

  undo() {
    this.flush();
    const back = this.undos.pop();
    if (!back) return;
    this.redos.push(this.saved);
    this.now = this.saved = back;
    this.publish();
  }

  redo() {
    this.flush();
    const forward = this.redos.pop();
    if (!forward) return;
    this.undos.push(this.saved);
    this.now = this.saved = forward;
    this.publish();
  }

  /** No more steps (the card closed). */
  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private make(): NoteHistoryState {
    return {
      ...this.now,
      canUndo: this.undos.length > 0 || this.now !== this.saved,
      canRedo: this.redos.length > 0 && this.now === this.saved,
    };
  }

  private publish() {
    this.snapshot = this.make();
    for (const l of this.listeners) l();
  }
}
