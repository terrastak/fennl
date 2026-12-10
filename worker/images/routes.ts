import { Hono, type Context } from "hono";
import {
  ABSOLUTE_MAX_IMAGE_BYTES,
  THUMB_MAX_BYTES,
  UPLOAD_MANY,
  detectImageType,
  isImageHash,
} from "../../shared/images";
import type { LimitRefusedDetails } from "../../shared/accountEvents";
import { inBackground, recordLimitRefusals } from "../account/events";
import { and, eq } from "drizzle-orm";
import { blockedImage, image } from "../db/schema";
import { householdEntitlements } from "../entitlements/entitlements";
import { householdMembers } from "../sync/push";
import { requireHousehold, type SignedIn } from "../household/requireHousehold";
import { readCapped } from "../body";
import { withinRateLimit } from "../rateLimit";
import {
  countImage,
  householdImageUsage,
  imageForHousehold,
  imageKey,
  thumbKey,
  uncountImage,
} from "./images";

// Photo upload and serving (phase D1; CLAUDE.md, "R2 and image rules"). Photos reach R2 only
// through here, only after the plan, rate limit, size, file type and quota checks, and leave it
// only to the household that owns them. Clients never get R2 addresses or credentials.

export const imageRoutes = new Hono<{ Bindings: Env; Variables: { signedIn: SignedIn } }>();

imageRoutes.use("/api/images/*", requireHousehold);

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** Photos of one upload-many request stored side by side (U32). */
const STORE_AT_ONCE = 8;

const hex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * Whose photo it will be: ?owner=, someone in the caller's household (a photo on a recipe belongs
 * to the recipe's owner, phase D2), or the caller. Null for anyone else.
 */
async function ownerFrom(signedIn: SignedIn, asked: string | undefined): Promise<string | null> {
  if (!asked || asked === signedIn.userId) return signedIn.userId;
  const people = await householdMembers(signedIn.db, signedIn.household.householdId);
  return people.includes(asked) ? asked : null;
}

type Plan = Awaited<ReturnType<typeof householdEntitlements>>;
type ImageContext = Context<{ Bindings: Env; Variables: { signedIn: SignedIn } }>;

/** Records a photo refused for a limit, for the admin console (U15); never while an admin acts. */
function refusals(c: ImageContext) {
  const { db, userId, household, impersonating } = c.var.signedIn;
  return async (refusal: Omit<LimitRefusedDetails, "what" | "origin">) => {
    if (impersonating) return;
    await inBackground(
      c,
      (async () => {
        const used =
          refusal.limit === "image_quota_bytes" || refusal.limit === "image_quota_count"
            ? await householdImageUsage(db, household.householdId)
            : null;
        await recordLimitRefusals(db, userId, [
          {
            ...refusal,
            ...(used
              ? { used: refusal.limit === "image_quota_bytes" ? used.bytes : used.count }
              : {}),
            what: "photo",
            origin: "server",
          },
        ]);
      })(),
    );
  };
}

/**
 * The upload rate limits for this many photos (each person a minute, each household a day),
 * counting every attempt, rejected ones too (spec.md D1, step 6). A limit of null means none.
 * Answers the limit passed, or null when within them.
 */
async function countLimits(
  c: ImageContext,
  plan: Plan,
  photos: number,
): Promise<{ limit: "image_uploads_per_minute" | "image_uploads_per_day"; max: number } | null> {
  const { db, userId, household } = c.var.signedIn;
  const perMinute = plan.image_uploads_per_minute;
  if (
    perMinute !== null &&
    !(await withinRateLimit(
      db,
      `image-upload:minute:${userId}`,
      { max: perMinute, windowMs: MINUTE },
      Date.now(),
      photos,
    ))
  ) {
    return { limit: "image_uploads_per_minute", max: perMinute };
  }
  const perDay = plan.image_uploads_per_day;
  if (
    perDay !== null &&
    !(await withinRateLimit(
      db,
      `image-upload:day:${household.householdId}`,
      { max: perDay, windowMs: DAY },
      Date.now(),
      photos,
    ))
  ) {
    return { limit: "image_uploads_per_day", max: perDay };
  }
  return null;
}

/** The bytes a minute each person may upload (U30): false when these would pass it. */
async function withinBytesLimit(c: ImageContext, plan: Plan, bytes: number): Promise<boolean> {
  const { db, userId } = c.var.signedIn;
  const max = plan.image_upload_bytes_per_minute;
  if (max === null) return true;
  return withinRateLimit(
    db,
    `image-upload-bytes:minute:${userId}`,
    { max, windowMs: MINUTE },
    Date.now(),
    bytes,
  );
}

type Stored =
  | { ok: true; hash: string; bytes: number; contentType: string; created: boolean }
  | { ok: false; status: 403 | 415 | 503; error: string; limit?: "bytes" | "count" };

/**
 * A photo's list copy sent with it: "own" for a photo small enough to be its own (U30; stored
 * once, its row's thumb_bytes 0, U32), the copy's bytes, or none (sent later on its own).
 */
type ThumbWith = "own" | Uint8Array | null;

/**
 * Checks one photo's type, counts it within the household's quota and stores it, with its list
 * copy when sent. If storing fails it's taken back out of the count, so nothing is counted that
 * isn't there.
 */
async function storePhoto(
  c: ImageContext,
  plan: Plan,
  owner: string,
  bytes: Uint8Array,
  thumb: ThumbWith,
): Promise<Stored> {
  const { db, household } = c.var.signedIn;
  const contentType = detectImageType(bytes);
  if (!contentType) return { ok: false, status: 415, error: "unsupported_type" };
  const own = thumb === "own" && bytes.byteLength <= THUMB_MAX_BYTES;
  const copy = thumb instanceof Uint8Array ? thumb : null;
  const copyType = copy ? detectImageType(copy) : null;
  if (copy && (copy.byteLength > THUMB_MAX_BYTES || !copyType)) {
    return { ok: false, status: 415, error: "unsupported_type" };
  }
  const hash = hex(await crypto.subtle.digest("SHA-256", bytes));
  // A photo an admin removed for breaking the rules can't come back (H2 part 3).
  if (await db.select().from(blockedImage).where(eq(blockedImage.hash, hash)).get()) {
    return { ok: false, status: 403, error: "photo_not_allowed" };
  }
  const key = imageKey(owner, hash);
  const now = new Date();
  const result = await countImage(
    db,
    {
      ownerUserId: owner,
      householdId: household.householdId,
      hash,
      bytes: bytes.byteLength,
      contentType,
    },
    { maxBytes: plan.image_quota_bytes, maxCount: plan.image_quota_count },
    now,
  );
  if (result.status === "full") {
    return { ok: false, status: 403, error: "image_quota_full", limit: result.limit };
  }
  if (result.status === "busy") return { ok: false, status: 503, error: "storage_busy" };
  // The same photo again only needs its stored copy checked; otherwise store it. The photo and
  // its list copy are stored side by side (U32).
  try {
    await Promise.all([
      (async () => {
        if (result.status === "stored" || !(await c.env.IMAGES.head(key))) {
          await c.env.IMAGES.put(key, bytes, { httpMetadata: { contentType } });
        }
      })(),
      copy && copyType
        ? c.env.IMAGES.put(thumbKey(owner, hash), copy, {
            httpMetadata: { contentType: copyType },
          })
        : null,
    ]);
    if (own || copy) {
      await db
        .update(image)
        .set({ thumbBytes: own ? 0 : (copy as Uint8Array).byteLength })
        .where(and(eq(image.ownerUserId, owner), eq(image.hash, hash)));
    }
  } catch (error) {
    console.error("Couldn't store a photo", error);
    if (result.status === "stored") await uncountImage(db, owner, hash, now);
    return { ok: false, status: 503, error: "storage_failed" };
  }
  return {
    ok: true,
    hash,
    bytes: bytes.byteLength,
    contentType,
    created: result.status === "stored",
  };
}

/** The household's photo usage against its quota, sent back after an upload. */
async function usageAfter(c: ImageContext, plan: Plan) {
  const used = await householdImageUsage(c.var.signedIn.db, c.var.signedIn.household.householdId);
  return { ...used, maxBytes: plan.image_quota_bytes, maxCount: plan.image_quota_count };
}

// POST /api/images/upload[?owner=]: the photo's bytes as the request body. Answers with its hash,
// which is its name from then on.
imageRoutes.post("/api/images/upload", async (c) => {
  const { db, household } = c.var.signedIn;
  const plan = await householdEntitlements(db, household.householdId);
  const refused = refusals(c);
  if (!plan.images_enabled) {
    await refused({ limit: "images_enabled" });
    return c.json({ error: "images_not_included" }, 403);
  }
  const owner = await ownerFrom(c.var.signedIn, c.req.query("owner"));
  if (!owner) return c.json({ error: "not_found" }, 404);

  const over = await countLimits(c, plan, 1);
  if (over) {
    await refused(over);
    const wait = over.limit === "image_uploads_per_day" ? DAY / 1000 : 60;
    return c.json({ error: "rate_limited" }, 429, { "retry-after": String(wait) });
  }

  const maxFileBytes = Math.min(plan.image_max_file_bytes ?? Infinity, ABSOLUTE_MAX_IMAGE_BYTES);
  const tooLarge = async (used?: number) => {
    await refused({
      limit: "image_max_file_bytes",
      ...(used !== undefined ? { used } : {}),
      max: maxFileBytes,
    });
    return c.json({ error: "image_too_large", maxBytes: maxFileBytes }, 413);
  };
  const declared = Number(c.req.header("content-length"));
  if (Number.isFinite(declared) && declared > maxFileBytes) return tooLarge(declared);
  const bytes = await readCapped(c.req.raw, maxFileBytes);
  if (!bytes) return tooLarge();
  if (!(await withinBytesLimit(c, plan, bytes.byteLength))) {
    await refused({
      limit: "image_upload_bytes_per_minute",
      max: plan.image_upload_bytes_per_minute ?? 0,
    });
    return c.json({ error: "rate_limited" }, 429, { "retry-after": "60" });
  }

  const stored = await storePhoto(c, plan, owner, bytes, null);
  if (!stored.ok) {
    if (stored.error === "image_quota_full") {
      await refused(
        stored.limit === "bytes"
          ? { limit: "image_quota_bytes", max: plan.image_quota_bytes }
          : { limit: "image_quota_count", max: plan.image_quota_count },
      );
      return c.json({ error: stored.error, limit: stored.limit }, 403);
    }
    return c.json(
      { error: stored.error },
      stored.status,
      stored.error === "storage_busy" ? { "retry-after": "60" } : {},
    );
  }
  return c.json(
    {
      hash: stored.hash,
      bytes: stored.bytes,
      contentType: stored.contentType,
      url: `/api/images/${stored.hash}`,
      usage: await usageAfter(c, plan),
    },
    stored.created ? 201 : 200,
  );
});

// POST /api/images/upload-many[?owner=]: up to UPLOAD_MANY.photos photos in one request (U30, a
// fast import), as form data: each a "photo" field, or a "small" one for a photo small enough to
// be its own list copy. Each is checked exactly as a single upload is; the rate limits count every
// photo sent. Answers each photo's hash, or why it wasn't kept, in the order sent.
imageRoutes.post("/api/images/upload-many", async (c) => {
  const { db, household } = c.var.signedIn;
  const plan = await householdEntitlements(db, household.householdId);
  const refused = refusals(c);
  if (!plan.images_enabled) {
    await refused({ limit: "images_enabled" });
    return c.json({ error: "images_not_included" }, 403);
  }
  const owner = await ownerFrom(c.var.signedIn, c.req.query("owner"));
  if (!owner) return c.json({ error: "not_found" }, 404);
  const declared = Number(c.req.header("content-length"));
  // Room for the form's own lines around the photos.
  const cap = UPLOAD_MANY.bytes + 64 * 1024;
  if (Number.isFinite(declared) && declared > cap) {
    return c.json({ error: "too_large", maxBytes: UPLOAD_MANY.bytes }, 413);
  }
  const body = await readCapped(c.req.raw, cap);
  if (!body) return c.json({ error: "too_large", maxBytes: UPLOAD_MANY.bytes }, 413);
  let form: FormData;
  try {
    form = await new Response(body, {
      headers: { "content-type": c.req.header("content-type") ?? "" },
    }).formData();
  } catch {
    return c.json({ error: "invalid" }, 400);
  }
  // Each photo is a "small" field (its own list copy) or a "photo" field, which a "thumb" field
  // right after it can give its list copy (U32).
  const photos: { bytes: Uint8Array; thumb: ThumbWith }[] = [];
  for (const [name, value] of form.entries()) {
    if (typeof value === "string") return c.json({ error: "invalid" }, 400);
    const bytes = new Uint8Array(await value.arrayBuffer());
    if (name === "thumb") {
      const last = photos.at(-1);
      if (!last || last.thumb !== null) return c.json({ error: "invalid" }, 400);
      last.thumb = bytes;
      continue;
    }
    if (name !== "photo" && name !== "small") return c.json({ error: "invalid" }, 400);
    photos.push({ bytes, thumb: name === "small" ? "own" : null });
  }
  if (photos.length === 0 || photos.length > UPLOAD_MANY.photos) {
    return c.json({ error: "invalid", maxPhotos: UPLOAD_MANY.photos }, 400);
  }
  const total = photos.reduce((sum, p) => sum + p.bytes.byteLength, 0);
  if (total > UPLOAD_MANY.bytes) {
    return c.json({ error: "too_large", maxBytes: UPLOAD_MANY.bytes }, 413);
  }

  const over = await countLimits(c, plan, photos.length);
  if (over) {
    await refused(over);
    const wait = over.limit === "image_uploads_per_day" ? DAY / 1000 : 60;
    return c.json({ error: "rate_limited" }, 429, { "retry-after": String(wait) });
  }
  if (!(await withinBytesLimit(c, plan, total))) {
    await refused({
      limit: "image_upload_bytes_per_minute",
      max: plan.image_upload_bytes_per_minute ?? 0,
    });
    return c.json({ error: "rate_limited" }, 429, { "retry-after": "60" });
  }

  const maxFileBytes = Math.min(plan.image_max_file_bytes ?? Infinity, ABSOLUTE_MAX_IMAGE_BYTES);
  const results: (
    | { hash: string; bytes: number; contentType: string }
    | { error: string; limit?: "bytes" | "count" }
  )[] = [];
  let full: "bytes" | "count" | null = null;
  // Several stored at once (U32): each photo's count and quota check is one SQL statement of its
  // own, so photos stored side by side can't slip past the household's allowance together.
  const one = async (photo: (typeof photos)[number], i: number) => {
    if (full) {
      results[i] = { error: "image_quota_full", limit: full };
      return;
    }
    if (photo.bytes.byteLength > maxFileBytes) {
      await refused({
        limit: "image_max_file_bytes",
        used: photo.bytes.byteLength,
        max: maxFileBytes,
      });
      results[i] = { error: "image_too_large" };
      return;
    }
    const stored = await storePhoto(c, plan, owner, photo.bytes, photo.thumb);
    if (stored.ok) {
      results[i] = { hash: stored.hash, bytes: stored.bytes, contentType: stored.contentType };
      return;
    }
    if (stored.error === "image_quota_full") {
      const limit = stored.limit ?? "count";
      if (!full) {
        full = limit;
        await refused(
          limit === "bytes"
            ? { limit: "image_quota_bytes", max: plan.image_quota_bytes }
            : { limit: "image_quota_count", max: plan.image_quota_count },
        );
      }
      results[i] = { error: stored.error, limit };
      return;
    }
    results[i] = { error: stored.error };
  };
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(STORE_AT_ONCE, photos.length) }, async () => {
      while (next < photos.length) {
        const i = next++;
        await one(photos[i] as (typeof photos)[number], i);
      }
    }),
  );
  return c.json({ photos: results, usage: await usageAfter(c, plan) });
});

// POST /api/images/:hash/thumb[?owner=]: the small copy of a photo already uploaded (phase D2),
// for lists. Not counted in the quota; checked like any upload, within the per-minute limit.
imageRoutes.post("/api/images/:hash/thumb", async (c) => {
  const { db, userId, household } = c.var.signedIn;
  const hash = c.req.param("hash");
  if (!isImageHash(hash)) return c.json({ error: "not_found" }, 404);
  const plan = await householdEntitlements(db, household.householdId);
  if (!plan.images_enabled) return c.json({ error: "images_not_included" }, 403);
  const owner = await ownerFrom(c.var.signedIn, c.req.query("owner"));
  if (!owner) return c.json({ error: "not_found" }, 404);
  const perMinute = plan.image_uploads_per_minute;
  if (
    perMinute !== null &&
    !(await withinRateLimit(db, `image-thumb:minute:${userId}`, {
      max: perMinute,
      windowMs: MINUTE,
    }))
  ) {
    return c.json({ error: "rate_limited" }, 429, { "retry-after": "60" });
  }
  const stored = await db
    .select({ deletedAt: image.deletedAt })
    .from(image)
    .where(and(eq(image.ownerUserId, owner), eq(image.hash, hash)))
    .get();
  if (!stored || stored.deletedAt) return c.json({ error: "not_found" }, 404);
  const tooLarge = () => c.json({ error: "image_too_large", maxBytes: THUMB_MAX_BYTES }, 413);
  const declared = Number(c.req.header("content-length"));
  if (Number.isFinite(declared) && declared > THUMB_MAX_BYTES) return tooLarge();
  const bytes = await readCapped(c.req.raw, THUMB_MAX_BYTES);
  if (!bytes) return tooLarge();
  const contentType = detectImageType(bytes);
  if (!contentType) return c.json({ error: "unsupported_type" }, 415);
  await c.env.IMAGES.put(thumbKey(owner, hash), bytes, { httpMetadata: { contentType } });
  await db
    .update(image)
    .set({ thumbBytes: bytes.byteLength })
    .where(and(eq(image.ownerUserId, owner), eq(image.hash, hash)));
  return c.json({ hash, bytes: bytes.byteLength }, 201);
});

// GET /api/images/:hash: a photo owned by someone in the caller's household. Allowed whatever the
// plan, so a lapsed account can still see and download its photos during the 90-day grace period
// (CLAUDE.md, "Lapsed subscriptions"). Anyone else's photo, and any photo that doesn't exist,
// look the same: not found.
async function serveImage(
  c: Context<{ Bindings: Env; Variables: { signedIn: SignedIn } }>,
  small: boolean,
) {
  const { db, userId, household } = c.var.signedIn;
  const hash = c.req.param("hash") ?? "";
  if (!isImageHash(hash)) return c.json({ error: "not_found" }, 404);
  const found = await imageForHousehold(db, household.householdId, userId, hash);
  if (!found) return c.json({ error: "not_found" }, 404);

  // The small copy, when there is one; otherwise the photo itself, kept only an hour (so a
  // small copy uploaded later is picked up). A photo that is its own small copy (thumb_bytes 0,
  // U32) is served as itself, and kept as long as any.
  const own = small && found.thumbBytes === 0;
  const thumb = small && found.thumbBytes !== null && !own;
  const tag = `"${hash}${thumb ? ".thumb" : small ? ".full" : ""}"`;
  // A photo never changes (its name is its content), so it can be kept for a year. "private":
  // shared caches must not keep it, since only its household may see it.
  const headers = {
    "cache-control": `private, max-age=${small && !thumb && !own ? 3600 : 31536000}${small && !thumb && !own ? "" : ", immutable"}`,
    etag: tag,
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  };
  if (c.req.header("if-none-match") === tag) {
    return new Response(null, { status: 304, headers });
  }
  const object = await c.env.IMAGES.get(
    thumb ? thumbKey(found.ownerUserId, hash) : imageKey(found.ownerUserId, hash),
  );
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, {
    headers: {
      ...headers,
      "content-type": thumb
        ? (object.httpMetadata?.contentType ?? "image/webp")
        : found.contentType,
      "content-length": String(object.size),
    },
  });
}

imageRoutes.get("/api/images/:hash", (c) => serveImage(c, false));

// GET /api/images/:hash/thumb: the small copy for lists (phase D2), or the photo if it has none.
imageRoutes.get("/api/images/:hash/thumb", (c) => serveImage(c, true));
