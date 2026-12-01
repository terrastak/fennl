import type { DraftPhoto } from "../../shared/drafts";
import type { PhotoChange } from "../../shared/sync";
import { saveChanges } from "../sync/useSync";
import { PhotoCache } from "./cache";
import { orderAfter } from "./order";
import { preparePhoto, type Prepared } from "./prepare";
import type { PhotoKind } from "./settings";
import { WebpEncoder } from "./webpEncoder";

// Adding photos to a recipe (phase D2), one at a time: prepare it on this device, upload it (for
// the recipe's owner, who owns the photo: decided 2026-10-09), upload its small copy, keep both
// here so they show at once, then save the photo on the recipe through the usual sync. Adding a
// photo needs a connection (decided 2026-10-09); text edits still work offline on Premium.

/** Why adding stopped, in words the screens turn into a message. */
export type AddPhotoProblem =
  | "offline"
  | "not_premium"
  | "quota_full"
  | "too_many"
  | "too_large"
  | "not_a_photo"
  | "rate_limited"
  | "failed";

export interface AddPhotosRequest {
  files: File[];
  recipeId: string;
  /** The recipe's owner: the photos are theirs. */
  ownerUserId: string;
  kind: PhotoKind;
  /** sortOrders of the photos already there (the new ones go after them). */
  existingOrders: number[];
  /** How many more the recipe may have. Null: no limit. */
  room: number | null;
  maxFileBytes: number | null;
  cache: PhotoCache;
  /** "person": the person chose this order (an import's cover), so Fennl leaves it (phase D4). */
  arrangedBy?: "person";
  /**
   * The recipe editor's draft (U27 part 3): each photo, once uploaded, goes into the draft here
   * instead of onto the recipe (Done puts it there).
   */
  keep?: (photo: DraftPhoto) => void;
  onProgress?(done: number, total: number): void;
}

export interface AddPhotosResult {
  added: number;
  problem: AddPhotoProblem | null;
}

let encoder: WebpEncoder | null = null;

/** The WebP encoder, started once and shared. */
export function photoEncoder(): WebpEncoder {
  encoder ??= new WebpEncoder();
  return encoder;
}

export class UploadProblem extends Error {
  constructor(readonly problem: AddPhotoProblem) {
    super(problem);
  }
}

async function send(url: string, body: Blob): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", body, credentials: "same-origin" });
  } catch {
    throw new UploadProblem("offline");
  }
  if (response.ok) return response;
  const error = ((await response.json().catch(() => ({}))) as { error?: string }).error;
  if (error === "images_not_included") throw new UploadProblem("not_premium");
  if (error === "image_quota_full") throw new UploadProblem("quota_full");
  if (response.status === 413) throw new UploadProblem("too_large");
  if (response.status === 415) throw new UploadProblem("not_a_photo");
  if (response.status === 429) throw new UploadProblem("rate_limited");
  throw new UploadProblem("failed");
}

/**
 * Uploads a prepared photo and its small copy for `ownerUserId` and keeps both on this device.
 * Returns its hash. Throws an UploadProblem.
 */
export async function uploadPrepared(
  prepared: Prepared,
  ownerUserId: string,
  cache: PhotoCache,
): Promise<string> {
  const owner = `?owner=${encodeURIComponent(ownerUserId)}`;
  const uploaded = await send(`/api/images/upload${owner}`, prepared.file);
  const { hash } = (await uploaded.json()) as { hash: string };
  await send(`/api/images/${hash}/thumb${owner}`, prepared.thumb);
  await cache.keep(hash, "full", prepared.file);
  await cache.keep(hash, "thumb", prepared.thumb);
  return hash;
}

/** One photo's answer from uploadMany: its hash, or why it wasn't kept. */
export type ManyUpload = { hash: string } | { problem: AddPhotoProblem };

/** A photo for uploadMany: its file, and its list copy (null: the photo is small enough to be its own). */
export interface ManyPhoto {
  file: Blob;
  thumb: Blob | null;
}

/**
 * Uploads several photos in one request (U30, U32: a Paprika import), up to UPLOAD_MANY at a
 * time, for `ownerUserId`, each with its list copy or as its own, and keeps the list copies here.
 * One answer per photo, in order. Throws an UploadProblem when the whole request was turned away
 * (offline, too many uploads a minute, a plan without photos).
 */
export async function uploadMany(
  photos: ManyPhoto[],
  ownerUserId: string,
  cache: PhotoCache,
): Promise<ManyUpload[]> {
  const form = new FormData();
  for (const photo of photos) {
    if (photo.thumb) {
      form.append("photo", photo.file, "photo");
      form.append("thumb", photo.thumb, "thumb");
    } else form.append("small", photo.file, "photo");
  }
  const owner = `?owner=${encodeURIComponent(ownerUserId)}`;
  let response: Response;
  try {
    response = await fetch(`/api/images/upload-many${owner}`, {
      method: "POST",
      body: form,
      credentials: "same-origin",
    });
  } catch {
    throw new UploadProblem("offline");
  }
  if (!response.ok) {
    const error = ((await response.json().catch(() => ({}))) as { error?: string }).error;
    if (error === "images_not_included") throw new UploadProblem("not_premium");
    if (response.status === 429) throw new UploadProblem("rate_limited");
    throw new UploadProblem("failed");
  }
  const answer = (await response.json()) as {
    photos: ({ hash: string } | { error: string })[];
  };
  return Promise.all(
    photos.map(async (photo, i): Promise<ManyUpload> => {
      const one = answer.photos[i];
      if (!one) return { problem: "failed" };
      if ("hash" in one) {
        await cache.keep(one.hash, "thumb", photo.thumb ?? photo.file);
        return { hash: one.hash };
      }
      const problem: AddPhotoProblem =
        one.error === "image_quota_full"
          ? "quota_full"
          : one.error === "image_too_large"
            ? "too_large"
            : one.error === "unsupported_type"
              ? "not_a_photo"
              : "failed";
      return { problem };
    }),
  );
}

export async function addPhotos(request: AddPhotosRequest): Promise<AddPhotosResult> {
  const { files, recipeId, ownerUserId, cache } = request;
  if (!navigator.onLine) return { added: 0, problem: "offline" };
  const wanted = request.room === null ? files : files.slice(0, Math.max(0, request.room));
  const orders = [...request.existingOrders];
  let added = 0;
  const webp = photoEncoder();
  try {
    for (const file of wanted) {
      request.onProgress?.(added, wanted.length);
      const prepared = await preparePhoto(file, request.kind, webp, request.maxFileBytes).catch(
        () => {
          throw new UploadProblem("not_a_photo");
        },
      );
      const hash = await uploadPrepared(prepared, ownerUserId, cache);
      if (request.keep) {
        request.keep({
          id: crypto.randomUUID(),
          imageHash: hash,
          width: prepared.width,
          height: prepared.height,
          takenAt: prepared.takenAt,
        });
        added += 1;
        continue;
      }
      const sortOrder = orderAfter(orders);
      orders.push(sortOrder);
      const change: PhotoChange = {
        kind: "photo",
        id: crypto.randomUUID(),
        recipeId,
        create: {
          imageHash: hash,
          role: "photo",
          width: prepared.width,
          height: prepared.height,
          takenAt: prepared.takenAt,
        },
        fields: request.arrangedBy ? { sortOrder, arrangedBy: request.arrangedBy } : { sortOrder },
        changedAt: Date.now(),
      };
      if (!(await saveChanges([change]))) throw new UploadProblem("failed");
      added += 1;
    }
  } catch (error) {
    return {
      added,
      problem: error instanceof UploadProblem ? error.problem : "failed",
    };
  }
  request.onProgress?.(added, wanted.length);
  return {
    added,
    problem: wanted.length < files.length ? "too_many" : null,
  };
}

/** What to tell people when adding photos stopped. */
export function problemText(problem: AddPhotoProblem, maxPerRecipe: number | null): string {
  switch (problem) {
    case "offline":
      return "Adding photos needs a connection. Your recipe is saved; try again when you're back online.";
    case "not_premium":
      return "Photos are a Premium feature.";
    case "quota_full":
      return "Your photo storage is full. Remove some photos to add more.";
    case "too_many":
      return `A recipe can have up to ${maxPerRecipe ?? "a limited number of"} photos.`;
    case "too_large":
      return "That photo is too large to add.";
    case "not_a_photo":
      return "That file isn't a photo Fennl can use. Try a JPEG, PNG, WebP or GIF.";
    case "rate_limited":
      return "That's a lot of photos at once. Wait a minute, then add the rest.";
    case "failed":
      return "The photo couldn't be added. Please try again.";
  }
}
