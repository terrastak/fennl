import {
  RECIPE_FIELDS,
  RECIPE_RULES,
  type RecipeContent,
  type RecipeField,
  type RecipeIssue,
} from "../../shared/recipe";
import { cleanLine, type ListKind } from "../../shared/recipeLines";

// Small pieces of the recipe editor (phase C6), kept apart so they can be tested on their own.

/**
 * Which of the list's lines the cursor is on (its place among the lines the text box makes:
 * blank lines don't count), or null on a blank line.
 */
export function lineAt(text: string, cursor: number, kind: ListKind): number | null {
  const before = text.slice(0, cursor).split("\n");
  const rawIndex = before.length - 1;
  const raw = text.split("\n");
  if (!cleanLine(raw[rawIndex] ?? "", kind)) return null;
  return raw.slice(0, rawIndex).filter((line) => cleanLine(line, kind)).length;
}

/** Where the list's line number `index` ends in the text box (blank lines don't count). */
export function lineEnd(text: string, index: number, kind: ListKind): number {
  let position = -1;
  let kept = -1;
  for (const raw of text.split("\n")) {
    position += raw.length + 1;
    if (cleanLine(raw, kind)) kept += 1;
    if (kept === index) return position;
  }
  return text.length;
}

/**
 * The text box with `from` changed to `to` in the list's line number `index` (blank lines don't
 * count): a likely fix taken with one tap on the review screen. Null when that line hasn't got it.
 */
export function replaceInLine(
  text: string,
  index: number,
  kind: ListKind,
  from: string,
  to: string,
): string | null {
  const raw = text.split("\n");
  let kept = -1;
  for (let i = 0; i < raw.length; i++) {
    if (!cleanLine(raw[i] ?? "", kind)) continue;
    kept += 1;
    if (kept !== index) continue;
    const line = raw[i] ?? "";
    if (!line.includes(from)) return null;
    raw[i] = line.replace(from, to);
    return raw.join("\n");
  }
  return null;
}

export { timeFromText } from "../../shared/recipeText";

/**
 * Alt+↑ / Alt+↓ in a text box: moves the line the cursor is on up or down one place, keeping the
 * cursor on it. Null at the top or bottom.
 */
export function moveLine(
  text: string,
  cursor: number,
  direction: -1 | 1,
): { text: string; cursor: number } | null {
  const lines = text.split("\n");
  let index = 0;
  let start = 0;
  while (index < lines.length - 1 && start + (lines[index]?.length ?? 0) < cursor) {
    start += (lines[index]?.length ?? 0) + 1;
    index += 1;
  }
  const target = index + direction;
  if (target < 0 || target >= lines.length) return null;
  const column = cursor - start;
  const moved = [...lines];
  [moved[index], moved[target]] = [moved[target] ?? "", moved[index] ?? ""];
  const newStart = moved.slice(0, target).reduce((sum, line) => sum + line.length + 1, 0);
  return { text: moved.join("\n"), cursor: newStart + column };
}

/** The recipe fields that differ between two versions. */
export function changedFields(before: RecipeContent, after: RecipeContent): RecipeField[] {
  return RECIPE_FIELDS.filter(
    (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
  );
}

/** Some fields of a recipe, for a change. */
export function pick(content: RecipeContent, fields: RecipeField[]): Partial<RecipeContent> {
  return Object.fromEntries(fields.map((field) => [field, content[field]]));
}

/** A web address as typed: "example.com/stew" gets its "https://"; empty is none. */
export function webAddress(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  return /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
}

/** What to say about a problem with a field, beside it. */
export function issueMessage(issue: RecipeIssue): string {
  const line = /^(?:ingredients|directions)\.(\d+)\./.exec(issue.path)?.[1];
  if (line !== undefined) return `Line ${Number(line) + 1} is too long.`;
  if (issue.path === "title" && issue.problem === "missing") return "Give the recipe a title.";
  if (issue.problem === "too_many") return `Up to ${RECIPE_RULES.linesPerList} lines.`;
  if (issue.problem === "too_long") return "This is too long.";
  if (issue.path === "source.url") return "This doesn't look like a web address.";
  if (issue.path.startsWith("times.")) return "That's longer than a month.";
  if (issue.path === "servings.count") return "A number from 1 up.";
  return "This can't be saved as it is.";
}
