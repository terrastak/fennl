import { carryNoteLinks } from "../../shared/noteLines";
import {
  RECIPE_FIELDS,
  type RecipeContent,
  type RecipeField,
  type RecipeOpinion,
} from "../../shared/recipe";
import { sourceLine, timeText } from "../../shared/recipeText";
import { formatServesOrMakes } from "../../shared/servings";
import type { SyncChange } from "../../shared/sync";
import type { RecipeVersion } from "../../shared/versions";
import { FIELD_NAMES } from "../import/review";

// Comparing a recipe with its earlier version, and putting the earlier one back (phase E13; the
// banner on the recipe page). Apart from the page so they can be tested.

export interface VersionDifference {
  /** A recipe field, or the person's own stars or note. */
  key: RecipeField | "rating" | "note";
  name: string;
  now: string;
  before: string;
}

/** A field's value, a missing one as nothing (note links are absent from older versions, U28). */
const valueOf = (content: RecipeContent, field: RecipeField) =>
  JSON.stringify(content[field] ?? null);

/** A field as people read it, whole: lines one per line, headings as they are. */
export function fieldText(content: RecipeContent, field: RecipeField): string {
  switch (field) {
    case "ingredients":
    case "directions":
      return content[field].map((line) => line.text).join("\n");
    case "times":
      return (["prep", "cook", "total"] as const)
        .map((k) => {
          const t = timeText(content.times[k]);
          return t ? `${k[0]?.toUpperCase()}${k.slice(1)}: ${t}` : null;
        })
        .filter(Boolean)
        .join("\n");
    case "servings":
      // As the "Serves or makes" box says it, so a change to the count alone shows (U27).
      return formatServesOrMakes(content.servings);
    case "source": {
      const s = content.source;
      return [s.kind === "person" ? s.name : sourceLine(s), s.url].filter(Boolean).join("\n");
    }
    case "nutrition":
      return content.nutrition?.text ?? (content.nutrition ? "Per serving" : "");
    case "difficulty":
      return content.difficulty ?? "";
    default:
      return String(content[field] ?? "");
  }
}

/** What differs between the recipe now and its earlier version, field by field. */
export function versionDifferences(
  now: RecipeContent,
  version: RecipeVersion,
  mine: RecipeOpinion | null,
  me: string,
): VersionDifference[] {
  const before = version.snapshot.content;
  const found: VersionDifference[] = [];
  for (const field of RECIPE_FIELDS) {
    // The notes' links aren't words to compare: put back with the notes' own (restoreChanges).
    if (field === "noteLinks" || valueOf(now, field) === valueOf(before, field)) continue;
    const a = fieldText(now, field);
    const b = fieldText(before, field);
    // A difference only in line ids or similar bookkeeping isn't one people can see.
    if (a === b) continue;
    found.push({ key: field, name: FIELD_NAMES[field], now: a || "None", before: b || "None" });
  }
  const theirs = version.snapshot.opinion;
  if (theirs && theirs.userId === me) {
    if ((mine?.rating ?? null) !== theirs.rating) {
      found.push({
        key: "rating",
        name: "Your stars",
        now: mine?.rating ? `${mine.rating} of 5` : "None",
        before: theirs.rating ? `${theirs.rating} of 5` : "None",
      });
    }
  }
  return found;
}

/**
 * The changes that put the earlier version back: every field that differs, as it was (its lines
 * with the ids they had), and the person's own stars when the version kept them. (Notes aren't
 * part of it: an update from Paprika adds its note as a new one, U7, so the earlier ones stay.)
 */
export function restoreChanges(
  recipeId: string,
  now: RecipeContent,
  version: RecipeVersion,
  mine: RecipeOpinion | null,
  me: string,
  at: number,
): SyncChange[] {
  const before = version.snapshot.content;
  const fields: Partial<RecipeContent> = {};
  for (const field of RECIPE_FIELDS) {
    if (field === "noteLinks") continue;
    if (valueOf(now, field) !== valueOf(before, field)) {
      (fields as Record<string, unknown>)[field] = before[field] ?? null;
    }
  }
  // The notes' links go back only with the notes (they're never shown as a difference of their
  // own): the version's, or for a version from before links (U28) the links of lines it still has.
  if ("notes" in fields) {
    const links =
      before.noteLinks !== undefined
        ? before.noteLinks
        : carryNoteLinks(now.notes, now.noteLinks, before.notes);
    if (JSON.stringify(links ?? null) !== valueOf(now, "noteLinks"))
      fields.noteLinks = links ?? null;
  }
  const changes: SyncChange[] = [];
  if (Object.keys(fields).length > 0) {
    changes.push({ kind: "recipe", id: recipeId, fields, changedAt: at });
  }
  const theirs = version.snapshot.opinion;
  if (theirs && theirs.userId === me) {
    const opinion: { rating?: number | null } = {};
    if ((mine?.rating ?? null) !== theirs.rating) opinion.rating = theirs.rating;
    if (Object.keys(opinion).length > 0) {
      changes.push({ kind: "opinion", recipeId, fields: opinion, changedAt: at });
    }
  }
  return changes;
}
