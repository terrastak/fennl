import { readCroutonRecipe } from "./crouton";
import type { LibraryApp } from "./libraryApps";
import { readMelaRecipe } from "./mela";
import { readPaprikaRecipe, type PaprikaProblem, type PaprikaRecipe } from "./paprika";

/** One recipe of an app's library file (its JSON, unpacked), read by that app's reader (U57). */
export function readLibraryRecipe(
  app: LibraryApp,
  json: unknown,
  entryName: string | null = null,
): PaprikaRecipe | { problem: PaprikaProblem } {
  switch (app) {
    case "paprika":
      return readPaprikaRecipe(json, entryName);
    case "mela":
      return readMelaRecipe(json, entryName);
    case "crouton":
      return readCroutonRecipe(json, entryName);
  }
}
