// Which parts of the code each browser test file covers, so a pull request runs only the browser
// tests its change can affect (scripts/pick-e2e.mjs; owner's choice 2026-12-05: checks under
// 5 minutes). Every browser test still runs on main after each merge (.github/workflows/
// browser-full.yml), so a miss here is caught there, minutes later, not lost.
//
// Paths are globs from the repository's root ("*" stays within a folder, "**" crosses folders).
// A file matches a test when it, or any file that imports it (directly or not), matches one of the
// test's globs, so shared code reaches the tests of every screen that uses it. A changed source
// file that reaches no test runs every test, so a new screen is never missed: add its test here.

/** Changed directly, these run every browser test: the build, the server, the app's frame. */
export const RUN_ALL = [
  "package.json",
  "package-lock.json",
  ".nvmrc",
  "playwright.config.ts",
  "vite.config.ts",
  "tsconfig*.json",
  "wrangler.jsonc",
  "*.html",
  "public/**",
  ".github/workflows/ci.yml",
  ".github/workflows/browser-*.yml",
  ".github/actions/**",
  "scripts/ensure-dev-vars.mjs",
  "scripts/pick-e2e.mjs",
  "e2e/areas.mjs",
  "e2e/*.setup.ts",
  "app/main.tsx",
  "app/App.tsx",
  "app/router.tsx",
  "app/navigation.ts",
  "app/globals.d.ts",
  "app/styles/**",
  "app/offline/**",
  "worker/index.ts",
  "worker/db/**",
  "worker/household/**",
  "worker/auth/**",
  "worker/body.ts",
  "worker/env.d.ts",
];

/** Changed, these need no browser test (CI's other checks cover them). */
export const NO_BROWSER_TESTS = [
  "**/*.test.ts",
  "**/*.test.tsx",
  "**/*.md",
  "docs/**",
  "import-quality/**",
  ".github/workflows/ai-compare.yml",
  ".github/workflows/cloudflare-access-check.yml",
  "scripts/build-extension.mjs",
  "scripts/check-migrations.mjs",
  "scripts/worker-secrets.mjs",
  "scripts/ci-times.mjs",
  "scripts/e2e-durations.mjs",
  "scripts/ship-pr.sh",
  // How long each test file takes: it decides which machine runs what, never what runs.
  "e2e/durations.json",
  "drizzle.config.ts",
  "eslint.config.js",
  ".prettierrc*",
  ".prettierignore",
  ".gitignore",
  "vitest.config.ts",
  "worker/test/**",
  "worker/test-env.d.ts",
];

/**
 * Sample files (pages, photos, recipes, documents): a change runs the browser tests that name the
 * file, and none if no test does (the unit tests use the rest).
 */
export const SAMPLE_FOLDERS = ["test_pages/", "test_images/", "test_recipes/", "test-docs/"];

/** Run whenever anything in the app changes: cheap, and catches a page that moves (U29). */
export const ON_ANY_APP_CHANGE = ["steadyLayout"];

/** Run on every pull request with code in it. */
export const ALWAYS = ["smoke"];

const recipeList = [
  "app/pages/RecipesPage*",
  "app/recipes/CardFace*",
  "app/recipes/library*",
  "app/recipes/LibraryProvider*",
  "app/recipes/ListMenu*",
  "app/recipes/list.module.css",
  "app/shell/**",
];
const filters = [
  "app/recipes/FilterBar*",
  "app/recipes/filterBar*",
  "app/recipes/FiltersPanel*",
  "app/recipes/filters*",
  "app/recipes/savedSearch*",
  "app/recipes/quickSearch*",
  "app/recipes/QuickSearch*",
  "app/recipes/QuickMenu*",
  "app/recipes/AddToQuick*",
  "app/recipes/SelectTools*",
  "app/shell/QuickSearches*",
];
const editor = [
  "app/recipes/RecipeEditor*",
  "app/recipes/editor*",
  "app/recipes/editing*",
  "app/recipes/fieldProblems*",
  "app/recipes/listEditor/**",
  "app/recipes/drafts/**",
  "app/recipes/NutritionFields*",
  "worker/drafts/**",
];
const recipePage = ["app/recipes/RecipePage*", "app/recipes/recipes.module.css"];
const importing = ["app/import/**", "worker/import/**", "worker/ai/**"];
const settings = ["app/pages/Settings*", "app/pages/Account*", "app/pages/PageHeader*"];
const admin = ["app/admin/**", "worker/admin/**", "admin.html"];

/** Each browser test file (e2e/<name>.spec.ts) and the code it covers. */
export const AREAS = {
  accessibility: ["app/account/**", "app/ui/**", ...settings],
  admin: [...admin],
  adminAccount: [...admin, "worker/account/**", "worker/email/**"],
  aiImport: [...importing, ...settings],
  aiWeb: [...importing],
  appearance: ["app/appearance/**", "worker/settings/**", ...settings],
  auth: ["app/auth/**", "app/account/**", "worker/account/**", "worker/email/**", ...settings],
  categories: ["app/categories/**", "worker/sync/**", ...recipeList],
  codes: ["worker/codes/**", "worker/entitlements/**", "app/auth/**", ...admin, ...settings],
  cook: ["app/cook/**", "app/timers/**", ...recipePage],
  devices: ["app/devices/**", "worker/devices/**", ...settings],
  discover: [
    "app/recipes/samples*",
    "app/sync/search*",
    "app/categories/RecipeCategories*",
    ...recipeList,
    ...settings,
  ],
  documents: [
    ...importing,
    "shared/wordDoc.ts",
    "shared/documentText.ts",
    "shared/savedPage.ts",
    "shared/plist.ts",
    "shared/linkFile.ts",
    "shared/importKinds.ts",
  ],
  drafts: [...editor, "app/recipes/DraftsPage*"],
  duplicates: [
    "app/recipes/DuplicatesPage*",
    "app/recipes/duplicateDismissals*",
    "app/recipes/MergePanel*",
    "app/recipes/merge*",
    "worker/duplicates/**",
  ],
  editor: [...editor, "app/categories/**", ...recipePage],
  email: ["app/account/**", "app/auth/**", "worker/account/**", "worker/email/**", ...settings],
  endlessList: [...recipeList, ...importing],
  export: ["app/export/**", "worker/export/**", ...settings],
  family: ["app/family/**", "worker/family/**", "shared/family.ts", ...settings],
  familyRecipes: [
    "app/family/**",
    "worker/family/**",
    "worker/sync/**",
    "app/sync/**",
    "app/recipes/merge*",
    "app/recipes/DuplicatesPage*",
    "shared/duplicates.ts",
    ...filters,
    ...recipeList,
    ...recipePage,
  ],
  extension: [
    "app/extension/**",
    "worker/extension/**",
    "extension/**",
    "worker/sharperPhotos/**",
    "app/photos/sharperPhotos*",
    ...importing,
    ...settings,
  ],
  feedback: ["app/pages/FeedbackPage*", "worker/feedback/**", ...settings],
  filterBar: [...filters, ...recipeList],
  filters: [...filters, ...recipeList],
  impersonation: ["app/acting/**", ...admin],
  import: [...importing, "app/photos/**", "worker/images/**"],
  importDrop: [
    ...importing,
    "app/shell/DropAnywhere*",
    "app/photos/PhotoEditor*",
    "app/scan/**",
    "app/extension/**",
    "worker/sharedFiles/**",
    "shared/sharedFiles.ts",
  ],
  "ingredient-trial": ["app/ingredient-trial/**", "ingredient-trial.html"],
  keyboard: [...recipeList, ...recipePage, ...editor],
  limits: ["app/limits/**", "worker/limits/**", "worker/entitlements/**", "worker/sync/**"],
  listEditor: [...editor, "app/recipes/NoteText*", "app/recipes/notes*", ...recipePage],
  navigation: ["app/pages/**", ...recipeList],
  nutrition: [
    "app/recipes/Nutrition*",
    "app/recipes/nutritionSetting*",
    ...recipePage,
    ...settings,
  ],
  offline: ["app/sync/**", "app/devices/**"],
  pans: ["app/recipes/PanControls*", "app/recipes/ScaleControls*", "app/recipes/scaling*"],
  paprika: [
    ...importing,
    "app/photos/**",
    "app/recipes/EarlierVersion*",
    "app/recipes/versions*",
    "worker/versions/**",
    "worker/images/**",
    "worker/sync/**",
  ],
  pasteText: [...importing],
  pdf: ["app/pdf/**", ...importing],
  "photo-trial": ["app/photo-trial/**", "photo-trial.html"],
  listColumns: [
    "app/recipes/ColumnMenus*",
    "app/recipes/columnMenus*",
    "app/recipes/listColumns*",
    "app/recipes/listSort*",
    "app/recipes/RecipeRow*",
    "app/recipes/listRows*",
    "shared/listColumns*",
    ...recipeList,
  ],
  categoryPanel: [
    "app/shell/Library*",
    "app/shell/CategoryEditing*",
    "app/shell/categoryEditing*",
    "app/recipes/menuKeys*",
    "app/categories/tree*",
    ...recipeList,
  ],
  sidePanel: [
    "app/shell/Library*",
    "app/shell/AppShell*",
    "app/shell/QuickSearches*",
    ...recipeList,
  ],
  listEdit: [
    "app/recipes/RecipeRow*",
    "app/recipes/RowEdits*",
    "app/recipes/rowEdits*",
    "app/recipes/saveChange*",
    "app/recipes/listSource*",
    "app/recipes/measureText*",
    "app/recipes/listRows*",
    "app/recipes/ColumnMenus*",
    "app/recipes/menuKeys*",
    "shared/listColumns*",
    ...recipeList,
  ],
  listView: [
    "app/recipes/RecipeRow*",
    "app/recipes/ListLetters*",
    "app/recipes/listView*",
    "app/recipes/listRows*",
    "shared/listView*",
    "shared/titleOrder*",
    ...recipeList,
  ],
  photos: ["app/photos/**", "worker/images/**", ...recipePage],
  photoViewer: ["app/photos/**", ...recipePage],
  print: ["app/print/**", ...recipePage],
  readingGaps: [
    "app/recipes/reportReadingGaps*",
    "app/recipes/readingGapsTold*",
    "worker/readingGaps/**",
    ...admin,
  ],
  recipeBox: [...recipeList, "app/categories/**"],
  recipes: [...recipeList, ...recipePage, "app/recipes/format*"],
  savedSearches: [...filters, "worker/savedSearches/**", "worker/settings/**", ...recipeList],
  scaling: [
    "app/recipes/ScaleControls*",
    "app/recipes/scaling*",
    "app/recipes/units*",
    ...recipePage,
  ],
  scan: ["app/scan/**", ...importing],
  scanCamera: ["app/scan/**"],
  search: ["app/sync/search*", "app/recipes/Highlight*", "app/recipes/highlight*", ...recipeList],
  select: ["app/recipes/SelectTools*", "app/recipes/selection*", ...recipeList],
  settings: ["app/account/**", "app/devices/**", "app/limits/**", "app/export/**", ...settings],
  sharperPhotos: [
    ...importing,
    "app/photos/**",
    "worker/sharperPhotos/**",
    "worker/images/**",
    "shared/sharperPhotos*",
    ...settings,
  ],
  smoke: [],
  steadyLayout: [],
  stepIngredients: [
    "app/recipes/StepIngredients*",
    "app/recipes/stepUses*",
    "app/cook/**",
    ...recipePage,
  ],
  "storage-trial": ["app/trial/**", "storage-trial.html"],
  subRecipes: ["app/recipes/SubRecipe*", "app/recipes/useLinkTargets*", ...recipePage],
  sync: ["app/sync/**", "worker/sync/**"],
  timerAlerts: ["app/timers/**", "worker/push/**"],
  timers: ["app/timers/**", "app/cook/**"],
  trash: ["app/recipes/TrashPage*", "app/recipes/trashNotice*", "worker/sync/trash*"],
  waitingList: [...importing],
};
