import { draftContent } from "../../shared/importDraft";
import { addBlockedBy, type AddLimit, type Usage } from "../../shared/limits";
import { paprikaProblemText, type PaprikaRecipe } from "../../shared/paprika";
import type { LibraryApp } from "../../shared/libraryApps";
import { readLibraryRecipe } from "../../shared/libraryRecipe";
import {
  PaprikaEntryError,
  paprikaEntries,
  readPaprikaEntry,
  type ByteSource,
  type PaprikaEntry,
} from "../../shared/paprikaFile";
import { recipeBytes, recipeIssues, type RecipeImport } from "../../shared/recipe";
import type { RecipeChange, SyncChange } from "../../shared/sync";
import { VERSION_RULES } from "../../shared/versions";
import { fileRecipeUnder, type CategoryTree } from "../categories/tree";
import { UploadProblem, type ManyPhoto, type ManyUpload } from "../photos/addPhotos";
import type { PhotoCache } from "../photos/cache";
import { readJpegInfo } from "../photos/jpegInfo";
import { orderAfter } from "../photos/order";
import { THUMB } from "../photos/prepare";
import { THUMB_MAX_BYTES, UPLOAD_MANY, detectImageType } from "../../shared/images";
import { keepVersions } from "../recipes/versionsApi";
import type { ImportedRecipe, RecipeDetail } from "../sync/dbProtocol";
import type { PhotoPlan } from "../sync/status";
import { updateChange } from "./review";

// Importing a Paprika 3 library (phase E13; spec.md E13). The file is opened on this device and
// read one recipe at a time (shared/paprikaFile.ts): first all of it for the preview, then again,
// a batch at a time, to import. Recipes come in as ordinary changes through sync and photos as
// ordinary uploads, so the server checks them like anything typed or added by hand.
//
// Owner's choices (2026-10-21): a recipe imported before (the same Paprika id) is updated when it
// changed in Paprika, if the person says so, and the version it had is kept first (every plan) so
// it can be compared and put back; the rest come in as new. Free imports up to its recipe limit,
// text only. Photos are added until the photo allowance is full; importing again fills in the
// ones missing. Choosing the file again imports again every recipe no longer in Fennl and never
// a second copy of one that is (owner's choice 2026-12-01); one found in Trash is brought back,
// imported afresh or skipped, as the person chooses in the preview.
//
// U30 (owner's request 2026-12-01: "come close to" Paprika's 10 seconds): the file is read once,
// for the preview, which keeps each recipe's text; the recipes are saved in large batches and
// sent straight away while the photos go alongside, several requests at a time. A photo already
// smaller than Fennl's list copy (Paprika's 280-pixel covers) is sent as it is, up to 25 to a
// request, and is its own list copy; a larger one is kept as it is when it fits (U32: at most
// 2400 px, within the file limit, upright, with no location), with only its list copy made, and
// converted only when it doesn't. Paprika's photo order is kept as the person's (owner's choice
// 2026-12-01), so Fennl never rearranges it.

/** Recipes' changes saved in one go. */
const SAVE_CHANGES = 400;

/** Recipes whose photos are read and sent together, and how many such groups may be on the way. */
const PHOTO_GROUP = 25;
const GROUPS_AT_ONCE = 8;

/** Photo requests on the way at once, and photos being got ready (their list copies made) at once. */
const REQUESTS_AT_ONCE = 8;
const PREPARING_AT_ONCE = 4;

/** How long to wait when the server says photos are coming too fast, and how many times. */
const RATE_WAIT_MS = 60_000;
const RATE_TRIES = 5;

export type PaprikaItemStatus =
  /** Not imported before. */
  | "new"
  /** Imported before and changed in Paprika since. */
  | "changed"
  /** Imported before, the same in Paprika. */
  | "unchanged"
  /** Imported before, and in Trash here: left there. */
  | "in_trash";

export interface PaprikaItem {
  entry: PaprikaEntry;
  uid: string;
  hash: string | null;
  title: string;
  /** Its text, as the recipe limits count it. */
  bytes: number;
  /** Its photos: Paprika's hash and size. */
  photos: { hash: string; bytes: number }[];
  status: PaprikaItemStatus;
  /** The recipe it was imported as before. */
  existing: ImportedRecipe | null;
  /** Its photos not brought in yet. */
  missingPhotos: string[];
  /** The recipe read for the preview, kept so the file isn't read again (its photos' data aren't). */
  recipe: PaprikaRecipe;
}

export interface PaprikaPreview {
  fileName: string;
  /** Which app's library it is (U57): Paprika's, Mela's or Crouton's. */
  app: LibraryApp;
  items: PaprikaItem[];
  /** Recipes in the file that couldn't be read, in words. */
  problems: { name: string; text: string }[];
  /** Entries in the file that aren't recipes (ignored). */
  others: number;
}

/** What an import would do, from the preview, the plan's limits and the person's choice. */
export interface PaprikaPlan {
  /** New recipes there's room for. */
  add: PaprikaItem[];
  /** New recipes past the plan's recipe limit. */
  needRoom: PaprikaItem[];
  /** The limit that left `needRoom` out (phase C11), when any did. */
  needRoomLimit: AddLimit | null;
  /** Changed in Paprika since they were imported. */
  changed: PaprikaItem[];
  unchanged: number;
  /** Imported before and in Trash here: the person chooses what happens to each. */
  inTrash: PaprikaItem[];
  /** Photos to bring in (none without photos on the plan), and about how many bytes. */
  photos: number;
  photoBytes: number;
}

/** The recipe's name in the file, for the problems list: "Fajitas.paprikarecipe" → "Fajitas". */
const entryTitle = (entry: PaprikaEntry) =>
  entry.name.replace(/^.*\//, "").replace(/\.(?:paprikarecipe|melarecipe|crumb)$/i, "");

/** The recipe a Paprika recipe was imported as before, by Paprika's id. */
function matchOf(existing: ImportedRecipe[]): Map<string, ImportedRecipe> {
  const byId = new Map<string, ImportedRecipe>();
  for (const recipe of existing) {
    const id = recipe.import.externalId;
    // A recipe out of Trash beats one in it (imported again after deleting the first).
    if (id && (!byId.has(id) || byId.get(id)?.inTrash)) byId.set(id, recipe);
  }
  return byId;
}

export function itemFor(
  entry: PaprikaEntry,
  recipe: PaprikaRecipe,
  existing: ImportedRecipe | undefined,
): PaprikaItem {
  const content = draftContent(recipe.draft);
  const brought = new Set(existing?.import.photos ?? []);
  const status: PaprikaItemStatus = !existing
    ? "new"
    : existing.inTrash
      ? "in_trash"
      : existing.import.externalHash !== recipe.hash
        ? "changed"
        : "unchanged";
  return {
    entry,
    uid: recipe.uid,
    hash: recipe.hash,
    title: content.title,
    bytes: recipeBytes(content),
    photos: recipe.photos.map((p) => ({ hash: p.hash, bytes: p.bytes })),
    status,
    existing: existing ?? null,
    missingPhotos: recipe.photos.map((p) => p.hash).filter((hash) => !brought.has(hash)),
    recipe: { ...recipe, photos: recipe.photos.map((p) => ({ ...p, data: null })) },
  };
}

/**
 * Reads the whole file for the preview: every recipe checked, matched with what was imported
 * before, photos counted (and not kept: they're read again when importing). Throws
 * PaprikaFileError when the file isn't a Paprika export.
 */
export async function previewPaprika(
  source: ByteSource,
  fileName: string,
  existing: ImportedRecipe[],
  maxRecipeBytes: number | null,
  onProgress: (done: number, total: number) => void,
  app: LibraryApp = "paprika",
): Promise<PaprikaPreview> {
  const { recipes: entries, others } = await paprikaEntries(source, app, fileName);
  const matches = matchOf(existing);
  const items: PaprikaItem[] = [];
  const problems: PaprikaPreview["problems"] = [];
  const seen = new Set<string>();
  for (const [i, entry] of entries.entries()) {
    if (i % 25 === 0) {
      onProgress(i, entries.length);
      // Let the page draw between batches.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const name = entryTitle(entry);
    let json: unknown;
    try {
      json = await readPaprikaEntry(source, entry, app);
    } catch (error) {
      const problem = error instanceof PaprikaEntryError ? error.problem : "damaged";
      problems.push({
        name,
        text: paprikaProblemText(problem === "too_large" ? "too_large" : "damaged"),
      });
      continue;
    }
    const recipe = readLibraryRecipe(app, json, entry.name);
    if ("problem" in recipe) {
      problems.push({ name, text: paprikaProblemText(recipe.problem) });
      continue;
    }
    if (seen.has(recipe.uid)) {
      problems.push({ name, text: paprikaProblemText("same_recipe") });
      continue;
    }
    seen.add(recipe.uid);
    const content = draftContent(recipe.draft);
    const issues = recipeIssues(content, maxRecipeBytes);
    if (issues.length > 0) {
      problems.push({
        name,
        text: issues.some((issue) => issue.problem === "too_large")
          ? "it's larger than one recipe can be"
          : "part of it is longer than a recipe can hold",
      });
      continue;
    }
    items.push(itemFor(entry, recipe, matches.get(recipe.uid)));
  }
  onProgress(entries.length, entries.length);
  return { fileName, app, items, problems, others };
}

/**
 * What importing would do: new recipes while the plan has room for them (in the file's order),
 * changed ones, and the photos to bring in when the plan has photos.
 */
export function planPaprika(
  preview: PaprikaPreview,
  usage: Usage | null,
  photos: PhotoPlan | null,
): PaprikaPlan {
  const room: Usage | null = usage ? { ...usage } : null;
  const plan: PaprikaPlan = {
    add: [],
    needRoom: [],
    needRoomLimit: null,
    changed: [],
    unchanged: 0,
    inTrash: [],
    photos: 0,
    photoBytes: 0,
  };
  const photosOn = photos?.enabled ?? false;
  for (const item of preview.items) {
    if (item.status === "new") {
      const limit = room ? addBlockedBy(room) : null;
      if (limit) {
        plan.needRoom.push(item);
        plan.needRoomLimit ??= limit;
        continue;
      }
      if (room) {
        room.recipes += 1;
        room.textBytes += item.bytes;
      }
      plan.add.push(item);
    } else if (item.status === "changed") plan.changed.push(item);
    else if (item.status === "unchanged") plan.unchanged += 1;
    else plan.inTrash.push(item);
    if (photosOn && item.status !== "in_trash") {
      const wanted = item.photos.filter((p) => item.missingPhotos.includes(p.hash));
      plan.photos += wanted.length;
      plan.photoBytes += wanted.reduce((sum, p) => sum + p.bytes, 0);
    }
  }
  return plan;
}

/** What happens to a recipe from an earlier import that's in Trash here (owner's choice 2026-12-01). */
export type TrashChoice = "restore" | "fresh" | "skip";

/** The person's choices in the preview. */
export interface PaprikaChoices {
  /** Also update the recipes that changed in Paprika. */
  updateChanged: boolean;
  /** For each recipe in Trash, by Paprika's id: left out means skip. */
  trash: ReadonlyMap<string, TrashChoice>;
}

/** How far an import has got, for the bar at the bottom of the window. */
export interface PaprikaProgress {
  stage: "recipes" | "photos" | "finishing";
  recipes: { done: number; total: number };
  photos: { done: number; total: number };
  /** Something worth saying meanwhile ("taking photos a little slower"), or null. */
  note: string | null;
}

// What the bar counts (U32, owner's request 2026-12-01: "the progress bar needs to accurately
// reflect where we are"): a recipe or photo is counted once it has reached the account, not when
// it's saved in this browser. Changes go to the account in the order they were saved, so each
// save's recipes and photos are in once that save's changes, and every one before them, have
// gone. The last step, "finishing", is then only the last saves and a check that all arrived.

/** A larger photo got ready to send. */
export interface ReadyPhoto {
  file: Blob;
  thumb: Blob;
  width: number;
  height: number;
  takenAt: number | null;
  /** Saved again smaller (it didn't fit as it was), not sent as it was. */
  converted: boolean;
}

/** How long an import's steps took, for the bar at its end (U32). */
export interface PaprikaTiming {
  recipesMs: number;
  photosMs: number;
  finishingMs: number;
  totalMs: number;
  /** Photos sent as they were, and photos saved again smaller first. */
  keptAsIs: number;
  converted: number;
}

/** A photo uploaded: its hash, and what the recipe's photo needs. */
export interface UploadedPhoto {
  hash: string;
  width: number;
  height: number;
  takenAt: number | null;
}

/** What the sync layer and the page give the import. */
export interface ImportContext {
  me: string;
  tree: CategoryTree;
  cache: PhotoCache | null;
  photos: PhotoPlan | null;
  /** Saves changes through sync; false when they couldn't be saved. */
  save(changes: SyncChange[]): Promise<boolean>;
  /** Sends what's waiting now, without waiting for it. */
  flush(): void;
  /** Sends everything waiting and waits until the server has it; false when it can't. */
  settle(): Promise<boolean>;
  getRecipe(id: string): Promise<RecipeDetail | null>;
  /** Photos with their list copies (or as their own), together (throws an UploadProblem). */
  uploadMany(photos: ManyPhoto[], owner: string): Promise<ManyUpload[]>;
  /**
   * A photo larger than a list copy got ready: kept as it is when it fits, with only its list copy
   * made (U32, owner's choice 2026-12-01), else made smaller as any photo is. Throws when it
   * isn't a photo Fennl can use.
   */
  preparePhoto(photo: Blob): Promise<ReadyPhoto>;
  now(): number;
  wait(ms: number): Promise<void>;
  onProgress(progress: PaprikaProgress): void;
  /** The person pressed Cancel: stop after the step under way. */
  cancelled(): boolean;
  /** Changes waiting to be sent to the account (U32: the bar counts what has reached it). */
  pending?(): number;
  /** Calls `check` every half second or so until the returned function is called (U32). */
  every?(check: () => void): () => void;
}

/** Saves changes for so many recipes and photos, counted once they reach the account (U32). */
type CountedSave = (changes: SyncChange[], recipes: number, photos: number) => Promise<boolean>;

export type PaprikaStop =
  /** The connection went, or saving failed: what's done is saved; choose the file again. */
  | "offline"
  /** Earlier versions couldn't be kept, so changed recipes were left as they were. */
  | "versions"
  /** The person cancelled: what's done is saved; choose the file again to carry on. */
  | "cancelled";

export interface PaprikaResult {
  added: number;
  updated: number;
  /** Brought back from Trash. */
  restored: number;
  photosAdded: number;
  /** Photos not brought in because the allowance is full, or another problem. */
  photosLeft: number;
  photoProblem: "quota_full" | "failed" | null;
  /**
   * Ingredient lines split because they looked like several run together (2026-12-18), in the
   * recipes added or updated, and those recipes' titles. Absent before then.
   */
  split?: { lines: number; titles: string[] };
  stopped: PaprikaStop | null;
  timing: PaprikaTiming;
  /**
   * This run's mark on every recipe it added, updated or put back (U33): when it started. The
   * list shows just those with `?import=` it.
   */
  run: string;
}

/** A recipe's run-together lines that were split, for the import's summary (2026-12-18). */
function noteSplit(result: PaprikaResult, recipe: PaprikaRecipe) {
  const lines = recipe.draft.splitLines ?? 0;
  if (lines === 0) return;
  result.split ??= { lines: 0, titles: [] };
  result.split.lines += lines;
  result.split.titles.push(recipe.draft.fields.title?.value ?? "");
}

function importRecord(
  recipe: PaprikaRecipe,
  now: number,
  photos: string[],
  run: string,
): RecipeImport {
  return {
    source: recipe.app ?? "paprika",
    importJobId: null,
    externalId: recipe.uid,
    externalHash: recipe.hash,
    importedAt: new Date(now).toISOString(),
    photos,
    run,
  };
}

/** The whole recipe, every field set, for a new one. */
function createChange(
  recipeId: string,
  recipe: PaprikaRecipe,
  now: number,
  run: string,
): RecipeChange {
  // The draft's content has every field, empty where Paprika has nothing.
  const fields = draftContent(recipe.draft);
  return {
    kind: "recipe",
    id: recipeId,
    create: {
      createdAt: recipe.createdAt ?? new Date(now).toISOString(),
      import: importRecord(recipe, now, [], run),
    },
    fields,
    changedAt: now,
  };
}

/**
 * Paprika's stars and notes, as the importing person's own, where Paprika has them. The notes
 * come as a note of theirs (U7); an update whose notes they don't already have adds them as a new
 * one, so nothing they wrote is replaced.
 */
/**
 * The importing person's stars from Paprika. Paprika's notes are the recipe's own (U35), in its
 * content, never a signed note: the export doesn't say who wrote them.
 */
function opinionChange(
  recipeId: string,
  recipe: PaprikaRecipe,
  mine: { rating: number | null; favorite: boolean } | null,
  now: number,
): SyncChange[] {
  const fields: { rating?: number; favorite?: boolean } = {};
  if (recipe.rating !== null && recipe.rating !== mine?.rating) fields.rating = recipe.rating;
  // A heart from the app (Mela's) is added, never taken away from one given in Fennl.
  if (recipe.favorite === true && !mine?.favorite) fields.favorite = true;
  if (Object.keys(fields).length === 0) return [];
  return [{ kind: "opinion", recipeId, fields, changedAt: now }];
}

function base64Bytes(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * A photo Fennl can send as it is, as its own list copy: a JPEG no larger than the list copy,
 * upright, with no location in it (only pixels ever leave the device with a location, spec.md
 * D2). Answers its size, or null when it must be prepared like any photo.
 */
export function smallAsItIs(
  bytes: Uint8Array,
): { width: number; height: number; takenAt: number | null } | null {
  if (bytes.byteLength > THUMB_MAX_BYTES) return null;
  const info = readJpegInfo(bytes);
  if (!info || info.width === 0 || info.height === 0) return null;
  if (info.orientation !== 1 || info.hasLocation) return null;
  if (Math.max(info.width, info.height) > THUMB.maxEdge) return null;
  return { width: info.width, height: info.height, takenAt: info.takenAt };
}

/** Runs tasks with at most `size` of them under way at once. */
function pool(size: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= size) await new Promise<void>((resolve) => waiting.push(resolve));
    running += 1;
    try {
      return await task();
    } finally {
      running -= 1;
      waiting.shift()?.();
    }
  };
}

/** One recipe's photos to bring in once its text is saved. */
interface PhotoJob {
  recipeId: string;
  owner: string;
  item: PaprikaItem;
  /** The Paprika version the recipe holds once its text is saved. */
  hash: string | null;
  brought: string[];
  /** sortOrders of its gallery photos now: new ones go after them. */
  orders: number[];
  /** Paprika's hashes of the photos to bring in, in Paprika's order. */
  wanted: string[];
}

type PhotoFailure = "unusable" | "quota_full" | "failed" | "offline";
type PhotoOutcome = UploadedPhoto | PhotoFailure | "skipped";

/**
 * Imports what the plan and the person's choices say: every recipe's text first, saved in large
 * batches and sent straight away, then (alongside) their photos. Returns what was done; anything
 * not done is picked up by choosing the file again.
 */
export async function runPaprikaImport(
  source: ByteSource,
  plan: PaprikaPlan,
  choices: PaprikaChoices,
  /** Recipes already imported with photos still to bring in. */
  fillPhotos: PaprikaItem[],
  ctx: ImportContext,
): Promise<PaprikaResult> {
  const startedAt = ctx.now();
  const run = new Date(startedAt).toISOString();
  const result: PaprikaResult = {
    added: 0,
    updated: 0,
    restored: 0,
    photosAdded: 0,
    photosLeft: 0,
    photoProblem: null,
    split: { lines: 0, titles: [] },
    stopped: null,
    timing: {
      recipesMs: 0,
      photosMs: 0,
      finishingMs: 0,
      totalMs: 0,
      keptAsIs: 0,
      converted: 0,
    },
    run,
  };
  const watching: { stop: (() => void) | undefined } = { stop: undefined };
  const timed = () => {
    watching.stop?.();
    result.timing.totalMs = ctx.now() - startedAt;
    return result;
  };
  const photosOn = Boolean(ctx.photos?.enabled && ctx.cache);
  const trashChoice = (item: PaprikaItem) => choices.trash.get(item.uid) ?? "skip";
  const adds = [...plan.add, ...plan.inTrash.filter((item) => trashChoice(item) === "fresh")];
  const updates = choices.updateChanged ? plan.changed : [];
  const restores = plan.inTrash.filter((item) => trashChoice(item) === "restore");
  const progress: PaprikaProgress = {
    stage: "recipes",
    recipes: { done: 0, total: adds.length + updates.length + restores.length },
    photos: {
      done: 0,
      total: photosOn
        ? [
            ...adds.map((item) => item.photos.length),
            ...[...updates, ...restores, ...fillPhotos].map((item) => item.missingPhotos.length),
          ].reduce((a, b) => a + b, 0)
        : 0,
    },
    note: null,
  };
  // Changes this import saved, and where each save's recipes and photos end in that order.
  const waitingBefore = ctx.pending?.() ?? 0;
  let queued = 0;
  const counted = { recipes: 0, photos: 0 };
  const marks: { end: number; recipes: number; photos: number }[] = [];
  const save: CountedSave = async (changes, recipes, photos) => {
    if (changes.length > 0 && !(await ctx.save(changes))) return false;
    queued += changes.length;
    counted.recipes += recipes;
    counted.photos += photos;
    marks.push({ end: queued, recipes: counted.recipes, photos: counted.photos });
    if (changes.length > 0) ctx.flush();
    return true;
  };
  /** Counts what has reached the account; true when that changed. */
  const recount = (): boolean => {
    const waiting = ctx.pending ? ctx.pending() : waitingBefore;
    const sent = Math.min(queued, Math.max(0, queued + waitingBefore - waiting));
    let recipes = 0;
    let photos = 0;
    for (const mark of marks) {
      if (mark.end > sent) break;
      recipes = mark.recipes;
      photos = mark.photos;
    }
    const changed = recipes !== progress.recipes.done || photos !== progress.photos.done;
    progress.recipes.done = recipes;
    progress.photos.done = photos;
    return changed;
  };
  const report = () => {
    recount();
    ctx.onProgress({
      ...progress,
      recipes: { ...progress.recipes },
      photos: { ...progress.photos },
    });
  };
  report();
  watching.stop = ctx.every?.(() => {
    if (recount()) report();
  });
  const jobs: PhotoJob[] = [];
  const made = new Map<string, string>();

  // Changed recipes: the server must have everything first, then keeps them as they are.
  if (updates.length > 0) {
    if (!(await ctx.settle())) {
      result.stopped = "offline";
      return timed();
    }
    const ids = updates.map((item) => item.existing?.id as string);
    for (let i = 0; i < ids.length; i += VERSION_RULES.recipesPerRequest) {
      const kept = await keepVersions(
        ids.slice(i, i + VERSION_RULES.recipesPerRequest),
        "paprika_update",
      );
      if (
        !kept ||
        ids.slice(i, i + VERSION_RULES.recipesPerRequest).some((id) => !kept.includes(id))
      ) {
        result.stopped = "versions";
        return timed();
      }
    }
  }

  // Every recipe's text, saved in large batches and sent at once.
  let changes: SyncChange[] = [];
  let pendingRecipes = 0;
  const saveText = async (): Promise<boolean> => {
    if (changes.length === 0) return true;
    if (!(await save(changes, pendingRecipes, 0))) return false;
    changes = [];
    pendingRecipes = 0;
    report();
    return true;
  };
  const text: { item: PaprikaItem; kind: "add" | "update" | "restore" }[] = [
    ...adds.map((item) => ({ item, kind: "add" as const })),
    ...updates.map((item) => ({ item, kind: "update" as const })),
    ...restores.map((item) => ({ item, kind: "restore" as const })),
  ];
  for (const { item, kind } of text) {
    if (ctx.cancelled()) {
      result.stopped = "cancelled";
      break;
    }
    const now = ctx.now();
    const recipe = item.recipe;
    if (kind === "add") {
      const recipeId = crypto.randomUUID();
      changes.push(createChange(recipeId, recipe, now, run));
      changes.push(...opinionChange(recipeId, recipe, null, now));
      changes.push(
        ...fileRecipeUnder(ctx.tree, recipeId, recipe.categories, { me: ctx.me, now }, made)
          .changes,
      );
      result.added += 1;
      noteSplit(result, recipe);
      jobs.push({
        recipeId,
        owner: ctx.me,
        item,
        hash: recipe.hash,
        brought: [],
        orders: [],
        wanted: recipe.photos.map((p) => p.hash),
      });
    } else {
      const existing = item.existing as ImportedRecipe;
      const detail = await ctx.getRecipe(existing.id);
      if (!detail) continue;
      if (kind === "update") {
        const imported = draftContent(recipe.draft);
        const update = updateChange(existing.id, detail.recipe, imported, now) ?? {
          kind: "recipe" as const,
          id: existing.id,
          fields: {},
          changedAt: now,
        };
        changes.push({
          ...update,
          import: { ...importRecord(recipe, now, existing.import.photos ?? [], run) },
        });
        const mine = detail.opinions.find((o) => o.userId === ctx.me);
        changes.push(
          ...opinionChange(
            existing.id,
            recipe,
            { rating: mine?.rating ?? null, favorite: mine?.favorite ?? false },
            now,
          ),
        );
        const tree = {
          ...ctx.tree,
          recipeOwners: { ...ctx.tree.recipeOwners, [existing.id]: existing.ownerUserId },
        };
        changes.push(
          ...fileRecipeUnder(tree, existing.id, recipe.categories, { me: ctx.me, now }, made)
            .changes,
        );
        result.updated += 1;
        noteSplit(result, recipe);
      } else {
        // Brought back from Trash as it was (owner's choice 2026-12-01), with any photos missing.
        changes.push({
          kind: "recipe",
          id: existing.id,
          fields: {},
          deleted: false,
          // Marked as this run's, so it shows with the rest of the import (U33).
          import: { ...existing.import, run },
          changedAt: now,
        });
        result.restored += 1;
      }
      jobs.push({
        recipeId: existing.id,
        owner: existing.ownerUserId,
        item,
        hash: kind === "update" ? recipe.hash : existing.import.externalHash,
        brought: existing.import.photos ?? [],
        orders: detail.photos.filter((p) => p.role === "photo").map((p) => p.sortOrder),
        wanted: item.missingPhotos,
      });
    }
    pendingRecipes += 1;
    if (changes.length >= SAVE_CHANGES && !(await saveText())) {
      result.stopped = "offline";
      return timed();
    }
  }
  if (!(await saveText())) {
    result.stopped = "offline";
    return timed();
  }

  // Photos already imported but missing on recipes that are otherwise the same.
  if (photosOn && result.stopped === null) {
    for (const item of fillPhotos) {
      const existing = item.existing as ImportedRecipe;
      const detail = await ctx.getRecipe(existing.id);
      if (!detail) continue;
      jobs.push({
        recipeId: existing.id,
        owner: existing.ownerUserId,
        item,
        hash: existing.import.externalHash,
        brought: existing.import.photos ?? [],
        orders: detail.photos.filter((p) => p.role === "photo").map((p) => p.sortOrder),
        wanted: item.missingPhotos,
      });
    }
  }

  result.timing.recipesMs = ctx.now() - startedAt;
  const withPhotos = jobs.filter((job) => job.wanted.length > 0);
  const photosFrom = ctx.now();
  if (!photosOn) {
    result.photosLeft = 0;
  } else if (result.stopped === null) {
    progress.stage = "photos";
    progress.photos.total = withPhotos.reduce((sum, job) => sum + job.wanted.length, 0);
    report();
    await importPhotos(source, withPhotos, ctx, result, progress, report, save, run);
  }
  result.timing.photosMs = ctx.now() - photosFrom;
  const finishingFrom = ctx.now();
  if (result.stopped === null || result.stopped === "cancelled") {
    progress.stage = "finishing";
    report();
    await ctx.settle();
    report();
  }
  result.timing.finishingMs = ctx.now() - finishingFrom;
  return timed();
}

/** Brings in the photos, groups of recipes at a time, several requests on the way at once. */
async function importPhotos(
  source: ByteSource,
  jobs: PhotoJob[],
  ctx: ImportContext,
  result: PaprikaResult,
  progress: PaprikaProgress,
  report: () => void,
  save: CountedSave,
  run: string,
) {
  // Shared by every group, so the limits hold across the import, not per group.
  const requests = pool(REQUESTS_AT_ONCE);
  const preparing = pool(PREPARING_AT_ONCE);
  const max = ctx.photos?.maxPerRecipe ?? null;
  /** Photos aren't sent once one stop says so (the allowance is full, the connection went). */
  let stopPhotos = false;

  /** Waits, then tries again, while the server says photos are coming too fast. */
  const retrying = async <T>(send: () => Promise<T>): Promise<T | PhotoFailure> => {
    for (let tries = 0; tries < RATE_TRIES; tries++) {
      try {
        return await send();
      } catch (error) {
        const problem = error instanceof UploadProblem ? error.problem : "failed";
        if (problem === "rate_limited") {
          progress.note = "Fennl is taking photos a little slower for a moment…";
          report();
          await ctx.wait(RATE_WAIT_MS);
          progress.note = null;
          report();
          continue;
        }
        if (problem === "offline") return "offline";
        if (problem === "quota_full" || problem === "not_premium") return "quota_full";
        if (problem === "not_a_photo" || problem === "too_large") return "unusable";
        return "failed";
      }
    }
    return "failed";
  };

  const sendGroup = async (group: PhotoJob[]) => {
    // Each recipe's photos read from the file once more (the preview kept only their text).
    const photos: { job: PhotoJob; hash: string; bytes: Uint8Array<ArrayBuffer> }[] = [];
    for (const job of group) {
      const room = max === null ? Infinity : Math.max(0, max - job.orders.length);
      const wanted = job.wanted.slice(0, room);
      if (wanted.length === 0) continue;
      let read: ReturnType<typeof readLibraryRecipe>;
      try {
        const app = job.item.recipe.app ?? "paprika";
        read = readLibraryRecipe(
          app,
          await readPaprikaEntry(source, job.item.entry, app),
          job.item.entry.name,
        );
      } catch {
        continue;
      }
      if ("problem" in read) continue;
      for (const hash of wanted) {
        const data = read.photos.find((p) => p.hash === hash)?.data;
        if (data) photos.push({ job, hash, bytes: base64Bytes(data) });
      }
    }
    const outcomes = new Map<(typeof photos)[number], PhotoOutcome>();
    // Every photo got ready: a small one is sent as it is, as its own list copy; a larger one is
    // kept as it is when it fits, with only its list copy made (U32), several at once.
    type Ready = {
      photo: (typeof photos)[number];
      send: ManyPhoto;
      size: { width: number; height: number; takenAt: number | null };
    };
    const ready: Ready[] = [];
    await Promise.all(
      photos.map((photo) => {
        const small = smallAsItIs(photo.bytes);
        if (small) {
          result.timing.keptAsIs += 1;
          ready.push({
            photo,
            send: { file: new Blob([photo.bytes], { type: "image/jpeg" }), thumb: null },
            size: small,
          });
          return null;
        }
        return preparing(async () => {
          if (stopPhotos || ctx.cancelled()) return;
          const type = detectImageType(photo.bytes) ?? "";
          try {
            const got = await ctx.preparePhoto(new Blob([photo.bytes], { type }));
            if (got.converted) result.timing.converted += 1;
            else result.timing.keptAsIs += 1;
            ready.push({
              photo,
              send: { file: got.file, thumb: got.thumb },
              size: { width: got.width, height: got.height, takenAt: got.takenAt },
            });
          } catch {
            outcomes.set(photo, "unusable");
          }
        });
      }),
    );

    // Sent together, by owner, up to UPLOAD_MANY a request, several requests at once.
    const byOwner = new Map<string, Ready[]>();
    for (const one of ready) {
      const owner = one.photo.job.owner;
      byOwner.set(owner, [...(byOwner.get(owner) ?? []), one]);
    }
    const tasks: Promise<void>[] = [];
    const sizeOf = (one: Ready) => one.send.file.size + (one.send.thumb?.size ?? 0);
    for (const [owner, list] of byOwner) {
      for (let i = 0; i < list.length;) {
        const batch: Ready[] = [];
        let bytes = 0;
        while (
          i < list.length &&
          batch.length < UPLOAD_MANY.photos &&
          (batch.length === 0 || bytes + sizeOf(list[i] as Ready) <= UPLOAD_MANY.bytes)
        ) {
          const next = list[i++] as Ready;
          batch.push(next);
          bytes += sizeOf(next);
        }
        tasks.push(
          requests(async () => {
            if (stopPhotos || ctx.cancelled()) return;
            const answer = await retrying(() =>
              ctx.uploadMany(
                batch.map((b) => b.send),
                owner,
              ),
            );
            batch.forEach((b, k) => {
              if (typeof answer === "string") {
                outcomes.set(b.photo, answer);
                return;
              }
              const one = answer[k];
              if (!one || "problem" in one) {
                const problem = one?.problem ?? "failed";
                outcomes.set(
                  b.photo,
                  problem === "quota_full"
                    ? "quota_full"
                    : problem === "not_a_photo" || problem === "too_large"
                      ? "unusable"
                      : "failed",
                );
                return;
              }
              outcomes.set(b.photo, { hash: one.hash, ...b.size });
            });
          }),
        );
      }
    }
    await Promise.all(tasks);

    // Each recipe's photos saved, in Paprika's order, marked as the person's (owner's choice
    // 2026-12-01), with the photos brought in recorded on the recipe.
    const changes: SyncChange[] = [];
    /** Photos settled in this group (added, or ones Fennl can't use), counted once saved. */
    let groupDone = 0;
    for (const job of group) {
      const mine = photos.filter((photo) => photo.job === job);
      const brought = [...job.brought];
      const orders = [...job.orders];
      for (const photo of mine) {
        const outcome = outcomes.get(photo) ?? "skipped";
        if (outcome === "unusable") {
          // A photo Fennl can't use (damaged, not an image): counted as brought, not tried again.
          brought.push(photo.hash);
          groupDone += 1;
          continue;
        }
        if (typeof outcome === "string") {
          if (outcome === "offline") {
            stopPhotos = true;
            result.stopped ??= "offline";
          } else if (outcome === "quota_full" || outcome === "failed") {
            stopPhotos = true;
            result.photoProblem ??= outcome;
          }
          continue;
        }
        const sortOrder = orderAfter(orders);
        orders.push(sortOrder);
        changes.push({
          kind: "photo",
          id: crypto.randomUUID(),
          recipeId: job.recipeId,
          create: {
            imageHash: outcome.hash,
            role: "photo",
            width: outcome.width,
            height: outcome.height,
            takenAt: outcome.takenAt,
          },
          fields: { sortOrder, arrangedBy: "person" },
          changedAt: ctx.now(),
        });
        brought.push(photo.hash);
        result.photosAdded += 1;
        groupDone += 1;
      }
      result.photosLeft += job.wanted.filter((hash) => !brought.includes(hash)).length;
      if (brought.length > job.brought.length) {
        const record = {
          ...importRecord(job.item.recipe, ctx.now(), brought, run),
          externalHash: job.hash,
        };
        changes.push({
          kind: "recipe",
          id: job.recipeId,
          import: record,
          fields: {},
          changedAt: ctx.now(),
        });
      }
    }
    if (!(await save(changes, 0, groupDone))) {
      stopPhotos = true;
      result.stopped ??= "offline";
    }
    report();
  };

  const groups: Promise<void>[] = [];
  let next = 0;
  for (; next < jobs.length; next += PHOTO_GROUP) {
    if (stopPhotos) break;
    if (ctx.cancelled()) {
      result.stopped ??= "cancelled";
      break;
    }
    groups.push(sendGroup(jobs.slice(next, next + PHOTO_GROUP)));
    if (groups.length >= GROUPS_AT_ONCE) await groups.shift();
  }
  await Promise.all(groups);
  // Recipes whose photos weren't reached: left for choosing the file again.
  for (const job of jobs.slice(next)) result.photosLeft += job.wanted.length;
}
