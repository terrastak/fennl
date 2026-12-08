import { useCallback, useEffect, useRef } from "react";
import type { ImportJobSummary } from "../../shared/importJobs";
import { addBlockedBy } from "../../shared/limits";
import type { SyncChange } from "../../shared/sync";
import { categoryTree, type CategoryTree } from "../categories/tree";
import { currentPhotoCache } from "../photos/usePhoto";
import { activeSyncClient, saveChanges, useCategoryTree, useSyncStatus } from "../sync/useSync";
import { saveMany } from "./saveMany";

// Recipes Fennl is fully sure of save by themselves (U55 part 2, owner's choices 2026-12-08):
// published web recipe data and clearly laid-out files, never what the AI read, one with parts to
// check or one that may already be in the recipe box. They're still listed afterwards, to open or
// undo; Undo removes the recipe completely, as if it was never imported (owner's choice).

/** What came of drafts once Fennl saved what it could. */
export interface AutoSaved {
  saved: { jobId: string; recipeId: string; title: string }[];
  /** Drafts left waiting for review. */
  waiting: ImportJobSummary[];
}

const clock = () => Date.now();

/** Saves the drafts Fennl is sure of; the rest wait. Never throws: on trouble, all wait. */
export function useAutoSave(run: string | undefined) {
  const status = useSyncStatus();
  const tree = useCategoryTree();
  // The importers keep the function they were first given, so it reads the page's latest state.
  const latest = useRef({ status, tree, run });
  useEffect(() => {
    latest.current = { status, tree, run };
  });
  return useCallback(async (jobs: ImportJobSummary[]): Promise<AutoSaved> => {
    // Opened straight from the browser's button, the plan may not be loaded yet: without it, a
    // Premium recipe would be saved as on Free, without its photos. Waited for, briefly.
    for (let i = 0; i < 40 && latest.current.status.photos === null; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const { status, run } = latest.current;
    // The categories may not have been read yet just after the page opens.
    const tree = latest.current.tree ?? (await loadCategoryTree());
    const me = activeSyncClient()?.userId;
    const usage = status.usage;
    // Over the plan's limits nothing saves by itself: the waiting list says why.
    if (!tree || !me || jobs.length === 0 || (usage && addBlockedBy(usage))) {
      return { saved: [], waiting: jobs };
    }
    try {
      const result = await saveMany({
        jobs: jobs.map((job) => ({ id: job.id, title: job.title })),
        tree,
        me,
        premium: status.photos?.enabled ?? false,
        photoLimits: {
          maxPerRecipe: status.photos?.maxPerRecipe ?? null,
          maxFileBytes: status.photos?.maxFileBytes ?? null,
        },
        cache: currentPhotoCache(),
        now: clock,
        auto: true,
        ...(run ? { run } : {}),
        onProgress: () => undefined,
      });
      const saved = new Set(result.saved);
      return { saved: result.recipes, waiting: jobs.filter((job) => !saved.has(job.id)) };
    } catch {
      return { saved: [], waiting: jobs };
    }
  }, []);
}

/** The category tree read now, for a save made before the page had read it; null if it can't be. */
export async function loadCategoryTree(): Promise<CategoryTree | null> {
  const client = activeSyncClient();
  if (!client) return null;
  try {
    return categoryTree(await client.getCategories(), client.userId);
  } catch {
    return null;
  }
}

/**
 * Undo for a recipe that saved by itself: moved to Trash and deleted for good at once, so it's
 * gone as if never imported. Answers whether it worked (it needs a connection).
 */
export async function removeImported(recipeId: string): Promise<boolean> {
  const client = activeSyncClient();
  if (!client) return false;
  const change: SyncChange = {
    kind: "recipe",
    id: recipeId,
    fields: {},
    deleted: true,
    changedAt: clock(),
  };
  if (!(await saveChanges([change]))) return false;
  try {
    await client.emptyTrash([recipeId]);
    return true;
  } catch {
    return false;
  }
}

/** The site a recipe came from, as a short name ("seriouseats.com"), or null. */
export function siteOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
