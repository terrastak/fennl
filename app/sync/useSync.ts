import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { SyncChange } from "../../shared/sync";
import { deviceId } from "../devices/deviceId";
import { categoryTree, type CategoryTree } from "../categories/tree";
import type {
  DraftItem,
  Member,
  LocalDraft,
  PrintSet,
  RecipeDetail,
  RecipeSummary,
  TrashItem,
} from "./dbProtocol";
import { keepSame } from "./sameRecipes";
import type { SearchResults } from "./search";
import { STARTING, type SyncStatus } from "./status";
import { SyncClient } from "./tabs";

// The app's way in to syncing (phase C4). There's one SyncClient per page, for the signed-in
// account; it starts the first time a page asks for it and lasts until the page closes (or
// another account signs in here).

let current: { userId: string; client: SyncClient } | null = null;

/** acting: an admin acting as this person (phase C12). */
export function syncClientFor(userId: string, acting = false): SyncClient {
  if (current?.userId === userId && current.client.acting === acting) return current.client;
  current?.client.stop();
  const client = new SyncClient(userId, deviceId(), acting);
  client.start();
  current = { userId, client };
  return client;
}

/** The running client, if the app has started one. */
export function activeSyncClient(): SyncClient | null {
  return current?.client ?? null;
}

const noSubscription = () => () => undefined;

/** Where syncing stands, updated as it changes. */
export function useSyncStatus(): SyncStatus {
  const client = activeSyncClient();
  return useSyncExternalStore(
    client?.subscribeStatus ?? noSubscription,
    client?.getStatus ?? (() => STARTING),
  );
}

/**
 * The recipe list from the local copy, read again whenever it changes. Null while loading. With
 * `drafts`, new recipes still drafts are in it too (U27 part 3: the recipe list and its counts);
 * everything else (linking, finding duplicates) sees only the recipe box.
 */
export function useRecipeList({ drafts = false }: { drafts?: boolean } = {}):
  RecipeSummary[] | null {
  const client = activeSyncClient();
  const [list, setList] = useState<RecipeSummary[] | null>(null);
  useEffect(() => {
    if (!client) return;
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .listRecipes()
        .then((recipes) => {
          if (call === latest) setList((before) => keepSame(before, recipes));
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client]);
  return useMemo(
    () => (drafts || !list?.some((recipe) => recipe.draft) ? list : list.filter((r) => !r.draft)),
    [list, drafts],
  );
}

/**
 * One recipe with everything its page shows, read again whenever the local copy changes.
 * Undefined while loading; null when it isn't here (or is in Trash).
 */
export function useRecipe(id: string): RecipeDetail | null | undefined {
  const client = activeSyncClient();
  const [detail, setDetail] = useState<{ id: string; value: RecipeDetail | null } | null>(null);
  useEffect(() => {
    if (!client) return;
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .getRecipe(id)
        .then((value) => {
          if (call === latest) setDetail({ id, value });
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client, id]);
  return detail?.id === id ? detail.value : undefined;
}

/** The household's category tree (phase C7), built again whenever the local copy changes. */
export function useCategoryTree(): CategoryTree | null {
  const client = activeSyncClient();
  const [tree, setTree] = useState<CategoryTree | null>(null);
  useEffect(() => {
    if (!client) return;
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .getCategories()
        .then((data) => {
          if (call === latest) setTree(categoryTree(data, client.userId));
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client]);
  return tree;
}

/** Saves changes together; false when they couldn't be saved (editing paused, for one). */
export async function saveChanges(changes: SyncChange[]): Promise<boolean> {
  try {
    await activeSyncClient()?.saveMany(changes);
    return true;
  } catch {
    return false;
  }
}

/**
 * Search results for what's typed (phase C8), read again whenever the local copy changes. Null
 * with nothing typed, or until the first answer.
 */
export function useSearch(query: string): SearchResults | null {
  const client = activeSyncClient();
  const [results, setResults] = useState<{ query: string; value: SearchResults } | null>(null);
  const wanted = query.trim();
  useEffect(() => {
    if (!client || !wanted) return;
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .search(wanted)
        .then((value) => {
          if (call === latest) setResults({ query: wanted, value });
        })
        .catch(() => undefined);
    };
    // A moment after typing stops.
    const timer = setTimeout(load, 120);
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [client, wanted]);
  if (!wanted) return null;
  // While a new answer is coming, the last one stays (so the list doesn't flash empty).
  return results?.value ?? null;
}

/**
 * Which recipes have each word in their ingredients (phase C13a), read again whenever the local
 * copy changes. Null with no words, or until the first answer.
 */
export function useIngredientMatches(words: string[]): Record<string, string[]> | null {
  const client = activeSyncClient();
  const key = words.join("\n");
  const [results, setResults] = useState<{ key: string; value: Record<string, string[]> } | null>(
    null,
  );
  useEffect(() => {
    if (!client || !key) return;
    let latest = 0;
    const wanted = key.split("\n");
    const load = () => {
      const call = ++latest;
      client
        .ingredientMatches(wanted)
        .then((value) => {
          if (call === latest) setResults({ key, value });
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client, key]);
  if (!key) return null;
  return results?.key === key ? results.value : null;
}

/**
 * Categories worth suggesting for a recipe (phase C13c), from the recipes most like it, read
 * again a moment after the local copy changes. Empty until there is an answer.
 */
export function useCategorySuggestions(recipeId: string): string[] {
  const client = activeSyncClient();
  const [found, setFound] = useState<{ recipeId: string; paths: string[] } | null>(null);
  useEffect(() => {
    if (!client) return;
    let latest = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      const call = ++latest;
      client
        .suggestCategories(recipeId)
        .then((paths) => {
          if (call === latest) setFound({ recipeId, paths });
        })
        .catch(() => undefined);
    };
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 400);
    };
    soon();
    const unsubscribe = client.subscribeChanges(soon);
    return () => {
      latest = -1;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [client, recipeId]);
  return found?.recipeId === recipeId ? found.paths : [];
}

/** What's in Trash (phase C9), read again whenever the local copy changes. Null while loading. */
export function useTrash(): TrashItem[] | null {
  const client = activeSyncClient();
  const [items, setItems] = useState<TrashItem[] | null>(null);
  useEffect(() => {
    if (!client) return;
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .listTrash()
        .then((value) => {
          if (call === latest) setItems(value);
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client]);
  return items;
}

/** How many recipes are in Trash (U21), counted again whenever the local copy changes. */
export function useTrashCount(): number | null {
  const client = activeSyncClient();
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!client) return;
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .countTrash()
        .then((value) => {
          if (call === latest) setCount(value);
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client]);
  return count;
}

/**
 * The household, the signed-in person first (G1 part 2), read again whenever the local copy
 * changes (someone joins or leaves). Null until known.
 */
export function useMembers(): Member[] | null {
  const client = activeSyncClient();
  const [members, setMembers] = useState<Member[] | null>(null);
  useEffect(() => {
    if (!client) return;
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .listMembers()
        .then((value) => {
          if (call !== latest) return;
          setMembers((before) =>
            before && JSON.stringify(before) === JSON.stringify(value) ? before : value,
          );
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client]);
  return members;
}

/** Every recipe's linked recipes (phase F3), read again whenever the local copy changes. */
export function useRecipeLinks(): Record<string, string[]> | null {
  const client = activeSyncClient();
  const [links, setLinks] = useState<Record<string, string[]> | null>(null);
  useEffect(() => {
    if (!client) return;
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .recipeLinks()
        .then((value) => {
          if (call === latest) setLinks(value);
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client]);
  return links;
}

/**
 * Recipes to print (phase F6), in order, read again whenever the local copy changes. Undefined
 * while loading.
 */
export function usePrintSet(
  ids: readonly string[],
  withLinked: boolean,
  withNotes = true,
): PrintSet | undefined {
  const client = activeSyncClient();
  const key = `${withLinked ? 1 : 0}${withNotes ? 1 : 0}:${ids.join(",")}`;
  const [set, setSet] = useState<{ key: string; value: PrintSet } | null>(null);
  useEffect(() => {
    if (!client) return;
    const [linked, notes, list] = [
      key[0] === "1",
      key[1] === "1",
      key.slice(3).split(",").filter(Boolean),
    ];
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .printRecipes(list, linked, notes)
        .then((value) => {
          if (call === latest) setSet({ key, value });
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client, key]);
  return set?.key === key ? set.value : undefined;
}

/**
 * The person's drafts (U27 part 3), newest change first, read again whenever the local copy
 * changes. Null while loading.
 */
export function useDrafts(): DraftItem[] | null {
  const client = activeSyncClient();
  const [items, setItems] = useState<DraftItem[] | null>(null);
  useEffect(() => {
    if (!client) return;
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .listDrafts()
        .then((value) => {
          if (call === latest) setItems(value);
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client]);
  return items;
}

/**
 * The person's draft of a recipe (U27 part 3), read again whenever the local copy changes.
 * Undefined while loading; null when there's none.
 */
export function useDraft(recipeId: string): LocalDraft | null | undefined {
  const client = activeSyncClient();
  const [draft, setDraft] = useState<{ id: string; value: LocalDraft | null } | null>(null);
  useEffect(() => {
    if (!client) return;
    let latest = 0;
    const load = () => {
      const call = ++latest;
      client
        .getDraft(recipeId)
        .then((value) => {
          if (call === latest) setDraft({ id: recipeId, value });
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = client.subscribeChanges(load);
    return () => {
      latest = -1;
      unsubscribe();
    };
  }, [client, recipeId]);
  return draft?.id === recipeId ? draft.value : undefined;
}
