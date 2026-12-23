import type { DirectionStep, IngredientLine } from "../../shared/recipe";
import { showIngredient, showStepPart, type Piece, type ShownLine } from "../../shared/scale";
import { amountPlace, amountWords, STAND_IN, usesInText } from "../../shared/stepAmounts";
import { amountLine, type PlacedStepUse, type StepUse } from "../../shared/stepIngredients";
import { placedWordLinks } from "../../shared/wordLinks";
import { restUnsure, shownUses, type ShownUse, type StepUsesContext } from "./stepUses";

// Steps with their amounts in the text (spec.md U70, owner's choices 2026-12-23), for the recipe
// page, cook mode and printouts: "Whisk the flour (1½ cups)", scaled and converted as the
// ingredient list shows the line. What has no clear place in the step is said under it.

/** An amount to put in a step's text, at a place in the step as written. */
export interface AddedAmount {
  at: number;
  /** "(1½ cups)". */
  piece: Piece;
}

export interface StepText {
  added: AddedAmount[];
  /** "Also: 2 tsp lemon zest · 1 tsp lime zest". */
  also: ShownUse[];
}

/** The step's words from `start` to `end`, as shown, with the amounts that go there. */
export function showStepText(
  text: string,
  start: number,
  end: number,
  added: readonly AddedAmount[],
  scaling: StepUsesContext["scaling"],
): ShownLine {
  const pieces: Piece[] = [];
  let changed = false;
  let from = start;
  const words = (to: number) => {
    if (to <= from) return;
    const line = showStepPart(text, from, to, scaling);
    pieces.push(...line.pieces);
    changed ||= line.changed;
    from = to;
  };
  for (const { at, piece } of added) {
    if (at <= start || at > end) continue;
    words(at);
    pieces.push({ text: " " }, piece);
  }
  words(end);
  // Whether the step's own words changed: only then is there an original to show.
  return { pieces, changed };
}

/** Every step's amounts, by step ID. */
export function stepTexts(
  uses: ReadonlyMap<string, PlacedStepUse[]>,
  lines: readonly IngredientLine[],
  steps: readonly DirectionStep[],
  scaling: StepUsesContext["scaling"],
): Map<string, StepText> {
  const textOf = (id: string) => lines.find((l) => l.id === id)?.text ?? "";
  const inText = usesInText(uses, steps, lines);
  const out = new Map<string, StepText>();
  for (const step of steps) {
    const { placed = [], rest = [] } = inText.get(step.id) ?? {};
    const under = new Set<StepUse>(rest);
    const found: { use: StepUse; at: number; piece: Piece }[] = [];
    for (const { use, after, word } of placed) {
      if (!("lineId" in use)) continue;
      const line = textOf(use.lineId);
      if (use.kind === "remaining" && restUnsure(use, line, scaling)) continue;
      const share = use.kind === "remaining" || use.kind === "part";
      const source = share ? amountLine(line, use.value, use.unit) : line;
      const words = amountWords(source, word, scaling.units);
      if (words === "") continue;
      let at = amountPlace(step.text, after, line, use.kind === "all" ? word : "");
      // Never inside linked words: after them.
      for (const { range } of placedWordLinks(step.text, step.links)) {
        if (at !== null && at > range[0] && at < range[1]) at = range[1];
      }
      if (words === null || at === null) {
        under.add(use);
        continue;
      }
      const shown = showIngredient(`${words}${STAND_IN}`, scaling, scaling.held.has(use.lineId));
      const said = shown.pieces
        .map((p) => p.text)
        .join("")
        .slice(0, -STAND_IN.length);
      found.push({
        use,
        at,
        piece: {
          text: `(${said.replace(/[()]/gu, "")})`,
          added: true,
          ...(shown.changed ? { changed: true } : {}),
        },
      });
    }
    // Two amounts after the same words wouldn't say which is which.
    const added = found.filter(({ use, at }) => {
      const shared = found.some((o) => o.use !== use && o.at === at);
      if (shared) under.add(use);
      return !shared;
    });
    const inOrder = (uses.get(step.id) ?? []).map(({ use }) => use).filter((u) => under.has(u));
    out.set(step.id, {
      added: added.map(({ at, piece }) => ({ at, piece })).sort((a, b) => a.at - b.at),
      also: shownUses(inOrder, { step, lines, steps, scaling, short: true }),
    });
  }
  return out;
}
