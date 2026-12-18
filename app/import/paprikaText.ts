import type { PaprikaProgress, PaprikaResult } from "./paprikaImport";
import { LIBRARY_APP_INFO, type LibraryApp } from "../../shared/libraryApps";

// What a library import (Paprika, Mela or Crouton) did, in words, for the Import page and the bar at the bottom of every page.

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a finished Paprika import did, in words. */
export function resultText(result: PaprikaResult, app: LibraryApp = "paprika"): string {
  const name = LIBRARY_APP_INFO[app].name;
  const parts: string[] = [];
  if (result.added > 0) parts.push(`Imported ${plural(result.added, "new recipe")}.`);
  if (result.restored > 0) {
    parts.push(`Brought back ${plural(result.restored, "recipe")} from Trash.`);
  }
  if (result.updated > 0) {
    parts.push(
      `Updated ${plural(result.updated, "recipe")} from ${name}; each one's earlier version is kept, and its page says so.`,
    );
  }
  if (result.photosAdded > 0) parts.push(`Added ${plural(result.photosAdded, "photo")}.`);
  if (result.split && result.split.lines > 0) {
    const titles = result.split.titles;
    const quoted = titles.map((t) => `“${t}”`);
    const where =
      quoted.length <= 3
        ? `in ${quoted.length > 1 ? `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}` : quoted[0]}`
        : `in ${plural(quoted.length, "recipe")}`;
    parts.push(
      `Split ${plural(result.split.lines, "ingredient line")} that ran two or more ingredients together, ${where}.`,
    );
  }
  if (
    result.added === 0 &&
    result.updated === 0 &&
    result.restored === 0 &&
    result.photosAdded === 0 &&
    result.stopped !== "cancelled"
  ) {
    parts.push("Nothing new was imported.");
  }
  if (result.photosLeft > 0) {
    parts.push(
      result.photoProblem === "quota_full"
        ? `Your photo storage is full, so ${plural(result.photosLeft, "photo")} weren't added. Make room, then choose the file again to add them.`
        : `${plural(result.photosLeft, "photo")} couldn't be added. Choose the file again to try them.`,
    );
  }
  if (result.stopped === "offline") {
    parts.push(
      "The import stopped because the connection went. What came in is saved; choose the file again to carry on.",
    );
  }
  if (result.stopped === "cancelled") {
    parts.push(
      "You cancelled the import. What came in is saved; choose the file again to carry on.",
    );
  }
  if (result.stopped === "versions") {
    parts.push(
      `Recipes that changed in ${name} were left as they are, since Fennl couldn't keep their earlier versions. Choose the file again to try once more.`,
    );
  }
  return parts.join(" ");
}

/**
 * "About 2 minutes left", from how fast the stage under way is going (the recipes take seconds,
 * the photos most of the time), once there's enough to go on; "" until then.
 */
export function timeLeft(progress: PaprikaProgress, stageElapsedMs: number): string {
  // The last step (U32): the last saves reaching the account, then a check that all arrived.
  if (progress.stage === "finishing") {
    const saving =
      progress.recipes.done < progress.recipes.total ||
      progress.photos.done < progress.photos.total;
    return saving ? "Saving the last ones to your account…" : "Checking everything arrived…";
  }
  const { done, total } = progress.stage === "photos" ? progress.photos : progress.recipes;
  if (total === 0 || done === 0 || stageElapsedMs < 3000 || done / total < 0.03) return "";
  const left = (stageElapsedMs / done) * (total - done);
  if (left < 10_000) return progress.stage === "photos" ? "A few seconds left" : "";
  if (left < 50_000) return `About ${Math.max(10, Math.round(left / 10_000) * 10)} seconds left`;
  if (left < 90_000) return "About a minute left";
  return `About ${Math.round(left / 60_000)} minutes left`;
}
