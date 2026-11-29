import type { DirectionStep, IngredientLine } from "../../shared/recipe";
import {
  cleanLine,
  directionsFromText,
  ingredientsFromText,
  setHeading,
  type ListKind,
} from "../../shared/recipeLines";
import { headingChoices } from "../recipes/listEditor/lineLooks";

/**
 * A small stand-in for the recipe editor's session (app/recipes/editorSession.ts) on the editor
 * test page (U28): it keeps both lists' text and lines, and Undo and Redo go back one save at a
 * time, a save being a pause in typing (a second), a paste or moved line on its own, or a
 * heading choice. Nothing is saved or sent anywhere.
 */

interface List {
  text: string;
  lines: readonly (IngredientLine | DirectionStep)[];
  /** The Heading button's choices by typed line, for the box. */
  choices: ReadonlyMap<number, boolean>;
}

export interface TrialState {
  ingredients: List;
  directions: List;
  canUndo: boolean;
  canRedo: boolean;
}

type Lists = Pick<TrialState, "ingredients" | "directions">;

function list(kind: ListKind, text: string, previous: List["lines"] = []): List {
  const lines =
    kind === "ingredients"
      ? ingredientsFromText(text, previous as IngredientLine[])
      : directionsFromText(text, previous as DirectionStep[]);
  return { text, lines, choices: headingChoices(text, kind, lines) };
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
    private readonly start: { ingredients: string; directions: string },
    private readonly pause = 1000,
  ) {
    this.now = this.saved = this.fresh();
    this.snapshot = this.make();
  }

  private fresh(): Lists {
    return {
      ingredients: list("ingredients", this.start.ingredients),
      directions: list("directions", this.start.directions),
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
  setText(kind: ListKind, text: string, apart = false) {
    if (text === this.now[kind].text) return;
    if (apart) this.flush();
    this.now = { ...this.now, [kind]: list(kind, text, this.now[kind].lines) };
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
    const raw = current.text.split("\n");
    if (!cleanLine(raw[typed] ?? "", kind)) return;
    const index = raw.slice(0, typed).filter((t) => cleanLine(t, kind)).length;
    const line = current.lines[index];
    if (!line) return;
    const lines = setHeading(current.lines, line.id, heading);
    this.now = {
      ...this.now,
      [kind]: { ...current, lines, choices: headingChoices(current.text, kind, lines) },
    };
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
