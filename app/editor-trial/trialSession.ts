import type { DirectionStep, IngredientLine } from "../../shared/recipe";
import {
  directionsFromText,
  ingredientsFromText,
  setHeading,
  type ListKind,
} from "../../shared/recipeLines";
import {
  headingChoices,
  keptIndex,
  lineLinks,
  type EditorKind,
} from "../recipes/listEditor/lineLooks";

/**
 * A small stand-in for the recipe editor's session (app/recipes/editorSession.ts) on the editor
 * test page (U28): it keeps both lists' text and lines (with their links to other recipes) and
 * the notes, and Undo and Redo go back one save at a time, a save being a pause in typing (a
 * second), a paste, moved line or Fennl's suggested change on its own, a heading choice, or a
 * link made or taken away. Nothing is saved or sent anywhere.
 */

interface List {
  text: string;
  lines: readonly (IngredientLine | DirectionStep)[];
  /** The Heading button's choices by typed line, for the box. */
  choices: ReadonlyMap<number, boolean>;
  /** The typed lines linked to a recipe, for the box's margin. */
  links: readonly { line: number; recipeId: string }[];
}

export interface TrialState {
  ingredients: List;
  directions: List;
  notes: { text: string };
  canUndo: boolean;
  canRedo: boolean;
}

type Lists = Pick<TrialState, "ingredients" | "directions" | "notes">;

/** Where the test page starts: the words, and which lines link to which recipe. */
export interface TrialStart {
  ingredients: string;
  directions: string;
  notes?: string;
  /** Lines (by their words) linked to a recipe at the start. */
  links?: readonly { kind: ListKind; words: string; recipeId: string }[];
}

function list(kind: ListKind, text: string, previous: List["lines"] = []): List {
  const lines =
    kind === "ingredients"
      ? ingredientsFromText(text, previous as IngredientLine[])
      : directionsFromText(text, previous as DirectionStep[]);
  return withLines(kind, text, lines);
}

function withLines(kind: ListKind, text: string, given: List["lines"]): List {
  // A heading never links to a recipe: a line made one loses its link, in the same undo step.
  const lines = given.map((line) => {
    if (!line.heading || !line.linkedRecipeId) return line;
    const copy = { ...line };
    delete copy.linkedRecipeId;
    return copy;
  });
  return {
    text,
    lines,
    choices: headingChoices(text, kind, lines),
    links: lineLinks(text, kind, lines),
  };
}

export class TrialSession {
  private saved: Lists;
  private now: Lists;
  private undos: Lists[] = [];
  private redos: Lists[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private snapshot: TrialState;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly start: TrialStart,
    private readonly pause = 1000,
  ) {
    this.now = this.saved = this.fresh();
    this.snapshot = this.make();
  }

  private fresh(): Lists {
    const linked = (kind: ListKind, text: string) => {
      const made = list(kind, text);
      const lines = made.lines.map((line) => {
        const link = this.start.links?.find((l) => l.kind === kind && line.text.includes(l.words));
        return link && !line.heading ? { ...line, linkedRecipeId: link.recipeId } : line;
      });
      return withLines(kind, text, lines);
    };
    return {
      ingredients: linked("ingredients", this.start.ingredients),
      directions: linked("directions", this.start.directions),
      notes: { text: this.start.notes ?? "" },
    };
  }

  private make(): TrialState {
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

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  /** What's typed since the last save becomes an undo step. */
  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.now === this.saved) return;
    this.undos.push(this.saved);
    this.redos = [];
    this.saved = this.now;
    this.publish();
  }

  /** Typing: saved a second after it stops. `apart`: a paste or a moved line, saved alone. */
  setText(kind: EditorKind, text: string, apart = false) {
    if (text === this.now[kind].text) return;
    if (apart) this.flush();
    this.now = {
      ...this.now,
      [kind]: kind === "notes" ? { text } : list(kind, text, this.now[kind].lines),
    };
    if (apart) this.flush();
    else {
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), this.pause);
    }
    this.publish();
  }

  /** The Heading button on typed line `typed` (from 0): its own undo step. */
  setHeading(kind: ListKind, typed: number, heading: boolean) {
    this.flush();
    const current = this.now[kind];
    const line = current.lines[keptIndex(current.text, kind, typed)];
    if (!line) return;
    const lines = setHeading(current.lines, line.id, heading);
    this.now = { ...this.now, [kind]: withLines(kind, current.text, lines) };
    this.flush();
  }

  /** A link made, changed or taken away (`null`) on typed line `typed` (from 0): an undo step. */
  setLink(kind: ListKind, typed: number, recipeId: string | null) {
    this.flush();
    const current = this.now[kind];
    const index = keptIndex(current.text, kind, typed);
    const line = current.lines[index];
    if (!line || line.heading || (line.linkedRecipeId ?? null) === recipeId) return;
    const lines = current.lines.map((l, i) => {
      if (i !== index) return l;
      const copy: IngredientLine | DirectionStep = { ...l, linkedRecipeId: recipeId };
      if (!recipeId) delete copy.linkedRecipeId;
      return copy;
    });
    this.now = { ...this.now, [kind]: withLines(kind, current.text, lines) };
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

  /** Back to the example recipe, with nothing to undo. */
  reset() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.undos = [];
    this.redos = [];
    this.now = this.saved = this.fresh();
    this.publish();
  }
}
