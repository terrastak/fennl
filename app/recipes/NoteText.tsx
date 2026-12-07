import type { NoteLink } from "../../shared/recipe";
import { noteLines } from "../../shared/noteLines";
import type { RecipeDetail } from "../sync/dbProtocol";
import { LinkedParts, StepLink } from "./SubRecipe";
import styles from "./recipes.module.css";

/**
 * A note's words on the recipe page (U28 part 2): the recipe's own note and each signed note. A
 * line ending in ":" is a bold heading, a blank line starts a new paragraph, and a linked line is
 * followed by the linked recipe's name as a link that opens it (as a linked step's is; never
 * shown in place); linked words (U49) are the link themselves. A linked recipe that's gone or in Trash only flags the line, whose words are
 * kept.
 */
export function NoteText({
  text,
  links,
  linked,
}: {
  text: string;
  links: readonly NoteLink[] | null | undefined;
  linked: RecipeDetail["linked"];
}) {
  const paragraphs: ReturnType<typeof noteLines>[] = [];
  let current: ReturnType<typeof noteLines> = [];
  for (const line of noteLines(text.trim(), links)) {
    if (line.blank) {
      if (current.length > 0) paragraphs.push(current);
      current = [];
    } else current.push(line);
  }
  if (current.length > 0) paragraphs.push(current);
  return (
    <div className={styles.noteText}>
      {paragraphs.map((lines, p) => (
        <div key={p} className={styles.notes}>
          {lines.map((line, i) => (
            <div key={i} className={line.heading ? styles.noteHeading : undefined}>
              {line.heading ? (
                <strong>{line.text.trim()}</strong>
              ) : (
                <LinkedParts
                  text={line.text}
                  parts={[{ line: { pieces: [{ text: line.text }], changed: false } }]}
                  links={line.links}
                  linked={linked}
                  what="note"
                />
              )}
              {line.linkedRecipeId ? (
                <StepLink targetId={line.linkedRecipeId} linked={linked} what="note" />
              ) : null}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
