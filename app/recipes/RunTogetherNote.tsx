import type { IngredientLine } from "../../shared/recipe";
import { runTogether, splitLineIn } from "../../shared/runTogether";
import { LogoMark } from "../shell/Logo";
import { saveChange } from "./saveChange";
import styles from "./recipes.module.css";

// Ingredient lines run together (2026-12-18, shared/runTogether.ts): an import splits the clear
// ones by itself; any left in a recipe (imported before, or less clear) are offered here as one
// tap, never split without the person. Only line breaks are added; Undo puts the line back.

/** Fennl's suggestion under a run-together line, or nothing. */
export function RunTogetherNote({
  recipeId,
  lines,
  line,
  onSplit,
}: {
  recipeId: string;
  lines: readonly IngredientLine[];
  line: IngredientLine;
  /** After splitting: the list as it was, for Undo. */
  onSplit: (before: readonly IngredientLine[]) => void;
}) {
  const found = line.heading ? null : runTogether(line.text);
  if (!found) return null;
  const split = () => {
    const next = splitLineIn(lines, line.id);
    if (!next) return;
    void saveChange({
      kind: "recipe",
      id: recipeId,
      fields: { ingredients: next },
      changedAt: Date.now(),
    });
    onSplit(lines);
  };
  return (
    <p className={styles.suggestion} role="note">
      <LogoMark size={18} />
      <span>
        <strong className={styles.suggestionLabel}>Fennl&rsquo;s suggestion:</strong> this looks
        like {found.parts.length === 2 ? "two" : found.parts.length} ingredients on one line.{" "}
        <button type="button" className={styles.suggestionButton} onClick={split}>
          Split {found.parts.length === 2 ? "it" : "them"}
        </button>
      </span>
    </p>
  );
}
