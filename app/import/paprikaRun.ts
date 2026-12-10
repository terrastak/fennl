import { useSyncExternalStore } from "react";
import type { AddLimit } from "../../shared/limits";
import type { ByteSource } from "../../shared/paprikaFile";
import type { SyncChange } from "../../shared/sync";
import type { CategoryTree } from "../categories/tree";
import { reportRefused } from "../limits/reportRefused";
import { photoEncoder, uploadMany, UploadProblem } from "../photos/addPhotos";
import { preparePhoto } from "../photos/prepare";
import { noteSharperPhotos } from "../photos/sharperPhotos";
import type { LibraryApp } from "../../shared/libraryApps";
import { currentPhotoCache } from "../photos/usePhoto";
import { listsOf, reportReadingGaps } from "../recipes/reportReadingGaps";
import type { PhotoPlan } from "../sync/status";
import { activeSyncClient, saveChanges } from "../sync/useSync";
import {
  runPaprikaImport,
  type PaprikaChoices,
  type PaprikaItem,
  type PaprikaPlan,
  type PaprikaProgress,
  type PaprikaResult,
} from "./paprikaImport";

// A Paprika import under way (U30, owner's choice 2026-12-01): it belongs to the page as a
// whole, not to the Import page, so it keeps going while the person moves around Fennl; its
// progress shows at the bottom of the window (ImportProgress), with Cancel. Only closing the tab
// or the browser stops it, and the browser asks first.

export interface PaprikaRun {
  fileName: string;
  /** Which app the library came from: Paprika, Mela or Crouton. */
  app: LibraryApp;
  progress: PaprikaProgress;
  /** When it started, and when the stage under way did (for "about N minutes left"). */
  startedAt: number;
  stageStartedAt: number;
  /** Cancel was pressed: it stops after the step under way. */
  cancelling: boolean;
  /** Once it's over: what it did. */
  result: PaprikaResult | null;
}

let run: PaprikaRun | null = null;
let cancel = false;
const listeners = new Set<() => void>();

function set(next: PaprikaRun | null) {
  run = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The import under way, or the last one's result until it's put away. */
export function usePaprikaRun(): PaprikaRun | null {
  return useSyncExternalStore(subscribe, () => run);
}

export function paprikaRunning(): boolean {
  return run !== null && run.result === null;
}

/** Cancel: the import stops after the step under way; what's in stays. */
export function cancelPaprikaRun() {
  if (!run || run.result) return;
  cancel = true;
  set({ ...run, cancelling: true });
}

/** Puts away a finished import's result. */
export function dismissPaprikaRun() {
  if (run?.result) set(null);
}

/** While an import runs, closing the tab or browser asks first. */
function askBeforeLeaving(event: BeforeUnloadEvent) {
  event.preventDefault();
  // Older browsers need this as well.
  event.returnValue = "";
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Sends everything waiting and waits until the server has it. False when it can't. */
export async function settleSync(tries = 240): Promise<boolean> {
  const client = activeSyncClient();
  if (!client) return false;
  for (let i = 0; i < tries; i++) {
    // From another tab the answer can take longer than a call may wait (U32): not yet, then.
    await client.syncNow().catch(() => undefined);
    const status = client.getStatus();
    if (status.phase === "saved" && status.pending === 0) return true;
    if (["offline", "signed_out", "upgrade", "unavailable"].includes(status.phase)) return false;
    await wait(500);
  }
  return false;
}

export interface StartPaprika {
  source: ByteSource;
  fileName: string;
  app: LibraryApp;
  plan: PaprikaPlan;
  choices: PaprikaChoices;
  fillPhotos: PaprikaItem[];
  /** Every recipe in the file, for noting those that may get sharper photos (U44). */
  items: PaprikaItem[];
  tree: CategoryTree;
  photos: PhotoPlan | null;
  /** New recipes left out for want of room (phase C11): told to the admin console afterwards. */
  needRoomLimit: AddLimit | null;
}

/** Starts an import (one at a time). Resolves with its result once it's over. */
export async function startPaprikaRun(start: StartPaprika): Promise<PaprikaResult | null> {
  const client = activeSyncClient();
  const me = client?.userId;
  if (!client || !me || paprikaRunning()) return null;
  cancel = false;
  const startedAt = Date.now();
  set({
    fileName: start.fileName,
    app: start.app,
    startedAt,
    stageStartedAt: startedAt,
    cancelling: false,
    result: null,
    progress: {
      stage: "recipes",
      recipes: { done: 0, total: 0 },
      photos: { done: 0, total: 0 },
      note: null,
    },
  });
  window.addEventListener("beforeunload", askBeforeLeaving);
  void client.holdRefresh(true);
  const cache = currentPhotoCache();
  let result: PaprikaResult;
  try {
    result = await runPaprikaImport(start.source, start.plan, start.choices, start.fillPhotos, {
      me,
      tree: start.tree,
      cache,
      photos: start.photos,
      save: async (changes: SyncChange[]) => {
        const saved = await saveChanges(changes);
        if (saved) reportReadingGaps(listsOf(changes));
        return saved;
      },
      flush: () => void client.syncNow(),
      settle: () => settleSync(),
      getRecipe: (id) => client.getRecipe(id),
      uploadMany: (photos, owner) => {
        if (!cache) throw new UploadProblem("failed");
        return uploadMany(photos, owner, cache);
      },
      // A larger photo is kept as it is when it fits (U32): only its list copy is made here.
      preparePhoto: async (photo) => {
        const prepared = await preparePhoto(
          photo,
          "dish",
          photoEncoder(),
          start.photos?.maxFileBytes ?? null,
          null,
          true,
        ).catch(() => {
          throw new UploadProblem("not_a_photo");
        });
        return { ...prepared, converted: prepared.file !== photo };
      },
      now: () => Date.now(),
      wait,
      onProgress: (progress) => {
        if (!run || run.result) return;
        const stageStartedAt =
          progress.stage === run.progress.stage ? run.stageStartedAt : Date.now();
        set({ ...run, progress, stageStartedAt });
      },
      cancelled: () => cancel,
      pending: () => client.getStatus().pending,
      every: (check) => {
        const timer = setInterval(check, 500);
        return () => clearInterval(timer);
      },
    });
  } catch {
    result = {
      added: 0,
      updated: 0,
      restored: 0,
      photosAdded: 0,
      photosLeft: 0,
      photoProblem: null,
      stopped: "offline",
      timing: { recipesMs: 0, photosMs: 0, finishingMs: 0, totalMs: 0, keptAsIs: 0, converted: 0 },
      run: new Date().toISOString(),
    };
  } finally {
    window.removeEventListener("beforeunload", askBeforeLeaving);
    void client.holdRefresh(false);
  }
  set({ ...(run as PaprikaRun), cancelling: false, result });
  // Recipes left out for want of room: the admin console sees it (phase U15). Sent after the
  // import, once the server's own count is at the limit too.
  if (start.needRoomLimit && result.stopped === null) reportRefused(start.needRoomLimit, "import");
  // Recipes whose cover is Paprika's small copy: Fennl looks for the sharp original quietly
  // afterwards (U44). Recipes already imported are noted too, so choosing the file again
  // brings sharper photos to them.
  // Only Paprika's export shrinks the photos; Mela's and Crouton's hold them whole.
  if (start.app === "paprika" && (result.stopped === null || result.stopped === "cancelled")) {
    void noteSharperPhotos(start.items).catch(() => undefined);
  }
  return result;
}
