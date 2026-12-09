import { missingLists } from "./aiAnswer";
import { draftIssues, type RecipeDraft } from "./importDraft";
import { IMPORT_RULES } from "./importJobs";
import { MIN_PAGE_TEXT, pageForAi } from "./pageText";
import { readWebRecipes } from "./webRecipe";

// Whether importing a web page would use the AI (phase E8), worked out the way Fennl's server
// decides it (worker/import/routes.ts and aiWeb.ts), so the browser's button can say so first
// (U55 part 5, owner's choice 2026-12-09: "If it is free, go ahead and import immediately. If it
// costs an AI credit, please inform the user and give them a chance to confirm or cancel.").

/** The recipes the server keeps from a page's own recipe data. */
export function publishedRecipes(html: string, pageUrl: string | null): RecipeDraft[] {
  return readWebRecipes(html, pageUrl)
    .filter((draft) => draftIssues(draft).length === 0)
    .slice(0, IMPORT_RULES.recipesPerPage);
}

export type WebImportCost =
  /** Read from its recipe data alone: free. */
  | "free"
  /** No recipe data: the page is read by the AI. */
  | "page"
  /** Recipe data without the ingredients or the directions: those are read by the AI. */
  | "fill";

/**
 * What importing this page costs, on a plan with AI imports. A page with too little text for a
 * recipe is never sent to the AI (Fennl just says it found none), so it's free.
 */
export function webImportCost(html: string, pageUrl: string | null): WebImportCost {
  const drafts = publishedRecipes(html, pageUrl);
  if (drafts.length > 0 && !drafts.some(missingLists)) return "free";
  if (pageForAi(html, pageUrl).text.length < MIN_PAGE_TEXT) return "free";
  return drafts.length === 0 ? "page" : "fill";
}
