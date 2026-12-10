// Other recipe apps whose whole library Fennl imports in one go (Paprika, phase E13; Mela and
// Crouton, owner's choice 2026-12-10, spec.md U57): each one's export file is read on the device,
// one recipe at a time, and every recipe goes through the same library import (app/import/
// paprikaImport.ts): new recipes added, ones changed in the app updated with their earlier version
// kept, photos brought in on Premium, and choosing the file again carrying on where it stopped.
// The formats are in docs/research/2026-12-08-recipe-app-formats.md.

export const LIBRARY_APPS = ["paprika", "mela", "crouton"] as const;
export type LibraryApp = (typeof LIBRARY_APPS)[number];

export const isLibraryApp = (value: unknown): value is LibraryApp =>
  (LIBRARY_APPS as readonly unknown[]).includes(value);

export interface LibraryAppInfo {
  /** The app's name, as people know it. */
  name: string;
  /** How to export the whole library from the app, in one sentence. */
  howToExport: string;
  /** The file's ending, as the app saves it. */
  fileEnding: string;
}

export const LIBRARY_APP_INFO: Record<LibraryApp, LibraryAppInfo> = {
  paprika: {
    name: "Paprika",
    howToExport:
      "In Paprika, choose File › Export, then All Recipes, and choose the .paprikarecipes file it saves.",
    fileEnding: ".paprikarecipes",
  },
  mela: {
    name: "Mela",
    howToExport:
      "In Mela on a Mac, right-click All Recipes in the sidebar, choose Export Recipes, and choose the .melarecipes file it saves.",
    fileEnding: ".melarecipes",
  },
  crouton: {
    name: "Crouton",
    howToExport:
      "In Crouton, export your recipes from its settings, and choose the .zip file it saves (a single recipe's .crumb file works too).",
    fileEnding: ".zip",
  },
};
