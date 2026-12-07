import {
  SHARPER_PHOTO_RULES,
  isBiggerPhoto,
  isSmallCover,
  nextBySite,
  type SharperPhotoCandidate,
  type SharperPhotoDue,
  type SharperPhotoResult,
} from "../../shared/sharperPhotos";
import type { PhotoChange, SyncChange } from "../../shared/sync";
import type { RecipePhoto } from "../../shared/recipe";
import type { PaprikaItem } from "../import/paprikaImport";
import { paprikaRunning } from "../import/paprikaRun";
import type { RecipeDetail } from "../sync/dbProtocol";
import type { SyncClient } from "../sync/tabs";
import { activeSyncClient, saveChanges } from "../sync/useSync";
import { photoEncoder, uploadPrepared, UploadProblem } from "./addPhotos";
import { photoAccount, photoCacheFor } from "./cache";
import { preparePhoto } from "./prepare";
import { SAME_PICTURE, pictureLikeness } from "./samePicture";
import { sharperPhotosOffHere } from "./sharperPhotoSetting";

// Sharper photos for recipes imported from Paprika (U44, owner's choices 2026-12-05). After an
// import, each recipe whose cover is Paprika's small copy is noted with the photo's web address;
// then, quietly while Fennl is open (no progress bar), one tab asks the server which are due, has
// the server fetch each photo, checks it's bigger and the same picture, uploads it as any photo
// and puts it in the cover's place through sync. Paused while offline, saving data, importing,
// with the switch off, without photos on the plan, or while an admin acts as the person.

/** When nothing is due, looked at again after this (or sooner, once an import notes more). */
const IDLE_MS = 15 * 60 * 1000;
/** After a problem (offline, the server busy), tried again after this. */
const AFTER_PROBLEM_MS = 5 * 60 * 1000;
/** While it may not run (hidden by the rules above), looked at again after this. */
const PAUSED_MS = 30_000;

/** What the worker needs, so it can be tried without a browser. */
export interface SharperDeps {
  recipe(id: string): Promise<RecipeDetail | null>;
  /**
   * The photo from the server: its file, "none" when there's none now, "busy" when its website
   * had its share for this moment, "stop" on a problem.
   */
  fetchPhoto(recipeId: string): Promise<Blob | "none" | "busy" | "stop">;
  /** The cover as stored, or null when it can't be had now. */
  cover(hash: string): Promise<Blob | null>;
  /** The photo's size, or null when it isn't one the browser can show. */
  size(photo: Blob): Promise<{ width: number; height: number } | null>;
  likeness(cover: Blob, photo: Blob): Promise<number>;
  /** Prepared and uploaded as any photo (throws an UploadProblem). */
  upload(
    photo: Blob,
    owner: string,
  ): Promise<{ hash: string; width: number; height: number; takenAt: number | null }>;
  save(changes: SyncChange[]): Promise<boolean>;
  done(recipeId: string, result: SharperPhotoResult): Promise<void>;
  now(): number;
}

/** The cover as imported, while it's still on the recipe (not in Trash). */
function coverOf(detail: RecipeDetail | null, hash: string): RecipePhoto | null {
  if (!detail || detail.recipe.deletedAt) return null;
  return detail.photos.find((photo) => photo.role === "photo" && photo.imageHash === hash) ?? null;
}

/** The changes putting the sharp photo in the cover's place: same spot, same arranger. */
export function swapChanges(
  cover: RecipePhoto,
  photo: { hash: string; width: number; height: number; takenAt: number | null },
  now: number,
  newId: string,
): PhotoChange[] {
  return [
    {
      kind: "photo",
      id: cover.id,
      recipeId: cover.recipeId,
      fields: {},
      deleted: true,
      changedAt: now,
    },
    {
      kind: "photo",
      id: newId,
      recipeId: cover.recipeId,
      create: {
        imageHash: photo.hash,
        role: "photo",
        width: photo.width,
        height: photo.height,
        takenAt: photo.takenAt,
      },
      fields: { sortOrder: cover.sortOrder, arrangedBy: cover.arrangedBy ?? null },
      changedAt: now,
    },
  ];
}

/**
 * One recipe: "next" to go on, "again" to try it again in a moment (its website had its share),
 * "stop" to pause after a problem (offline, the server busy, the photo allowance full).
 */
export async function sharpenOne(
  due: SharperPhotoDue,
  deps: SharperDeps,
  newId: () => string = () => crypto.randomUUID(),
): Promise<"next" | "again" | "stop"> {
  const before = coverOf(await deps.recipe(due.recipeId), due.imageHash);
  if (!before) {
    await deps.done(due.recipeId, "photo_gone");
    return "next";
  }
  const photo = await deps.fetchPhoto(due.recipeId);
  if (photo === "none") return "next";
  if (photo === "busy") return "again";
  if (photo === "stop") return "stop";
  const size = await deps.size(photo);
  if (!size) {
    await deps.done(due.recipeId, "unusable");
    return "next";
  }
  if (!isBiggerPhoto(size, before)) {
    await deps.done(due.recipeId, "not_bigger");
    return "next";
  }
  const cover = await deps.cover(due.imageHash);
  if (!cover) return "stop";
  if ((await deps.likeness(cover, photo)) < SAME_PICTURE) {
    await deps.done(due.recipeId, "not_same");
    return "next";
  }
  let uploaded: Awaited<ReturnType<SharperDeps["upload"]>>;
  try {
    const detail = await deps.recipe(due.recipeId);
    uploaded = await deps.upload(photo, detail?.recipe.ownerUserId ?? "");
  } catch (error) {
    const problem = error instanceof UploadProblem ? error.problem : "failed";
    if (problem === "not_a_photo" || problem === "too_large") {
      await deps.done(due.recipeId, "unusable");
      return "next";
    }
    return "stop";
  }
  // Looked at again: someone may have changed the photos meanwhile.
  const cover2 = coverOf(await deps.recipe(due.recipeId), due.imageHash);
  if (!cover2) {
    await deps.done(due.recipeId, "photo_gone");
    return "next";
  }
  if (!(await deps.save(swapChanges(cover2, uploaded, deps.now(), newId())))) return "stop";
  await deps.done(due.recipeId, "replaced");
  return "next";
}

// ---------------------------------------------------------------------------------------------
// Noting recipes after an import
// ---------------------------------------------------------------------------------------------

/**
 * The recipes of a Paprika file whose cover is still a small copy, with the photo's web address:
 * those Fennl may make sharper. `recipes` gives each imported recipe by Paprika's id.
 */
export async function candidatesOf(
  items: PaprikaItem[],
  recipeFor: (uid: string) => string | null,
  detailOf: (id: string) => Promise<RecipeDetail | null>,
): Promise<SharperPhotoCandidate[]> {
  const out: SharperPhotoCandidate[] = [];
  for (const item of items) {
    const photoUrl = item.recipe.imageUrl;
    const recipeId = recipeFor(item.uid);
    if (!photoUrl || !recipeId) continue;
    const detail = await detailOf(recipeId);
    if (!detail || detail.recipe.deletedAt) continue;
    const cover = detail.photos
      .filter((photo) => photo.role === "photo")
      .sort((a, b) => a.sortOrder - b.sortOrder)[0];
    if (!cover || !isSmallCover(cover)) continue;
    out.push({
      recipeId,
      imageHash: cover.imageHash,
      photoUrl,
      pageUrl: item.recipe.pageUrl ?? null,
    });
  }
  return out;
}

/** Notes a Paprika file's recipes that may get sharper photos, then wakes the worker. */
export async function noteSharperPhotos(items: PaprikaItem[]): Promise<void> {
  const client = activeSyncClient();
  if (!client || client.acting || !client.getStatus().photos?.enabled) return;
  const imported = await client.importedRecipes("paprika");
  const byUid = new Map<string, string>();
  for (const recipe of imported) {
    const uid = recipe.import.externalId;
    if (uid && !recipe.inTrash) byUid.set(uid, recipe.id);
  }
  const candidates = await candidatesOf(
    items,
    (uid) => byUid.get(uid) ?? null,
    (id) => client.getRecipe(id),
  );
  for (let i = 0; i < candidates.length; i += SHARPER_PHOTO_RULES.notePerRequest) {
    try {
      const res = await fetch("/api/sharper-photos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: candidates.slice(i, i + SHARPER_PHOTO_RULES.notePerRequest),
        }),
      });
      if (!res.ok) return;
    } catch {
      return;
    }
  }
  if (candidates.length > 0) wake();
}

// ---------------------------------------------------------------------------------------------
// The worker
// ---------------------------------------------------------------------------------------------

let started: SyncClient | null = null;
let wakeUp: (() => void) | null = null;

/** Cuts a wait short: something new may be due. */
function wake() {
  wakeUp?.();
}

function saveData(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

/** Whether the worker may run now, for this person. */
function mayRun(client: SyncClient): boolean {
  return (
    activeSyncClient() === client &&
    !client.acting &&
    client.getStatus().photos?.enabled === true &&
    sharperPhotosOffHere() !== true &&
    navigator.onLine &&
    !saveData() &&
    !paprikaRunning()
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      if (wakeUp === done) wakeUp = null;
      resolve();
    }
    wakeUp = done;
  });
}

function realDeps(client: SyncClient): SharperDeps {
  const cache = photoCacheFor(photoAccount(client.userId, client.acting));
  return {
    recipe: (id) => client.getRecipe(id),
    fetchPhoto: async (recipeId) => {
      try {
        const res = await fetch(`/api/sharper-photos/${encodeURIComponent(recipeId)}/photo`);
        if (res.status === 204 || res.status === 404) return "none";
        if (res.status === 429) return "busy";
        if (!res.ok) return "stop";
        return await res.blob();
      } catch {
        return "stop";
      }
    },
    cover: (hash) => cache.get(hash, "full").catch(() => null),
    size: async (photo) => {
      try {
        const bitmap = await createImageBitmap(photo, { imageOrientation: "from-image" });
        const size = { width: bitmap.width, height: bitmap.height };
        bitmap.close();
        return size;
      } catch {
        return null;
      }
    },
    likeness: (cover, photo) => pictureLikeness(cover, photo),
    upload: async (photo, owner) => {
      const prepared = await preparePhoto(
        photo,
        "dish",
        photoEncoder(),
        client.getStatus().photos?.maxFileBytes ?? null,
        null,
        true,
      ).catch(() => {
        throw new UploadProblem("not_a_photo");
      });
      const hash = await uploadPrepared(prepared, owner, cache);
      return { hash, width: prepared.width, height: prepared.height, takenAt: prepared.takenAt };
    },
    save: async (changes) => {
      const saved = await saveChanges(changes);
      if (saved) void client.syncNow();
      return saved;
    },
    done: async (recipeId, result) => {
      await fetch(`/api/sharper-photos/${encodeURIComponent(recipeId)}/done`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ result }),
      }).catch(() => undefined);
    },
    now: () => Date.now(),
  };
}

async function due(): Promise<SharperPhotoDue[] | null> {
  try {
    const res = await fetch("/api/sharper-photos/due");
    if (!res.ok) return null;
    return ((await res.json()) as { due: SharperPhotoDue[] }).due;
  } catch {
    return null;
  }
}

async function work(client: SyncClient) {
  const deps = realDeps(client);
  while (activeSyncClient() === client) {
    if (!mayRun(client)) {
      // Looked at again as soon as what it waits on changes (the plan arriving just after the
      // page opens, the connection coming back), else after a while.
      const stop = client.subscribeStatus(wake);
      window.addEventListener("online", wake);
      await sleep(PAUSED_MS);
      stop();
      window.removeEventListener("online", wake);
      continue;
    }
    const list = await due();
    if (list === null) {
      await sleep(AFTER_PROBLEM_MS);
      continue;
    }
    if (list.length === 0) {
      await sleep(IDLE_MS);
      continue;
    }
    if ((await workThrough(list, deps, () => mayRun(client))) === "stop") {
      await sleep(AFTER_PROBLEM_MS);
    }
  }
}

/** When each website was last asked, so it's asked at most once a second (kept between lists). */
const lastAsked = new Map<string, number>();

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Works through a list as fast as the websites allow (owner's wishes 2026-12-06): different
 * websites at the same time (up to `atOnce`, so Fennl stays quick on the device), one website asked
 * at most once a second; no other waiting. "stop" after a problem.
 */
export async function workThrough(
  list: readonly SharperPhotoDue[],
  deps: SharperDeps,
  mayGoOn: () => boolean,
  asked: Map<string, number> = lastAsked,
): Promise<"done" | "stop"> {
  const queue = [...list];
  const busy = new Set<string>();
  let stopped = false;
  const worker = async () => {
    while (!stopped && queue.length > 0) {
      if (!mayGoOn()) {
        stopped = true;
        return;
      }
      const next = nextBySite(queue, (item) => item.site, busy, asked, deps.now());
      if (next.item === null) {
        await pause(next.waitMs);
        continue;
      }
      const item = next.item;
      queue.splice(queue.indexOf(item), 1);
      busy.add(item.site);
      asked.set(item.site, deps.now());
      try {
        const result = await sharpenOne(item, deps);
        if (result === "stop") stopped = true;
        // Its website had its share this moment: again once it's had a rest.
        if (result === "again") queue.push(item);
      } finally {
        busy.delete(item.site);
      }
    }
  };
  await Promise.all(Array.from({ length: SHARPER_PHOTO_RULES.atOnce }, worker));
  return stopped ? "stop" : "done";
}

/**
 * Starts the worker for the signed-in person, once per sign-in, in one tab at a time (the others
 * wait to take over). Called by the app's frame on every page.
 */
export function startSharperPhotos(): void {
  const client = activeSyncClient();
  if (!client || client.acting || started === client) return;
  started = client;
  const run = () => work(client).catch(() => undefined);
  if (typeof navigator !== "undefined" && navigator.locks) {
    void navigator.locks.request("fennl:sharper-photos", run).catch(() => undefined);
  } else {
    void run();
  }
}
