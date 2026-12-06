import { and, eq, inArray, isNull, lte, lt, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import {
  SHARPER_HELD_PREFIX,
  SHARPER_PHOTO_RESULTS,
  SHARPER_PHOTO_RULES,
  noteRequest,
  siteOf,
  type SharperPhotoDue,
  type SharperPhotoResult,
  type SharperPhotoState,
} from "../../shared/sharperPhotos";
import { user } from "../db/auth-schema";
import { recipe, sharperPhoto } from "../db/schema";
import { householdEntitlements } from "../entitlements/entitlements";
import { requireHousehold, type SignedIn } from "../household/requireHousehold";
import { ownHostsOf } from "../images/webFetch";
import { withinRateLimit } from "../rateLimit";
import { householdMembers } from "../sync/push";
import { findSharperPhoto, type Found } from "./find";

// Sharper photos for recipes imported from Paprika (U44; shared/sharperPhotos.ts). The import notes
// each recipe whose cover is Paprika's small copy; the app, quietly while Fennl is open, asks
// which are due, has the server fetch each photo (Fennl's server, saying it's Fennl), checks it's
// bigger and the same picture, uploads it as any photo and puts it in the cover's place through
// sync, then says it's done. The owner's switch (Settings › Recipes) decides for their recipes.
// Not while an admin acts as someone: nothing is noted, fetched or marked.

type SessionEnv = { Bindings: Env; Variables: { signedIn: SignedIn } };

export const sharperPhotoRoutes = new Hono<SessionEnv>();

sharperPhotoRoutes.use("/api/sharper-photos", requireHousehold);
sharperPhotoRoutes.use("/api/sharper-photos/*", requireHousehold);

/** How a fetched photo is answered: never cached, never run as anything but a picture. */
const PHOTO_HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; sandbox",
};

/** D1 takes at most 100 values in one statement. */
const ID_CHUNK = 90;

/** The rows of recipes whose owner is in the caller's household. */
const visible = (members: string[]) => inArray(sharperPhoto.ownerUserId, members);

// POST /api/sharper-photos {items}: recipes whose cover may be replaced. A recipe already noted keeps
// what it has (so importing again doesn't try a failed one over and over). Only recipes of the
// household's members; others are left out.
sharperPhotoRoutes.post("/api/sharper-photos", async (c) => {
  const { db, household, impersonating } = c.var.signedIn;
  if (impersonating) return c.json({ error: "not_while_impersonating" }, 403);
  const items = noteRequest(await c.req.json<unknown>().catch(() => null));
  if (!items) return c.json({ error: "invalid" }, 400);
  const plan = await householdEntitlements(db, household.householdId);
  if (!plan.images_enabled) return c.json({ noted: 0 });
  const members = await householdMembers(db, household.householdId);
  const owners = new Map<string, string>();
  const ids = [...new Set(items.map((item) => item.recipeId))];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const rows = await db
      .select({ id: recipe.id, ownerUserId: recipe.ownerUserId })
      .from(recipe)
      .where(
        and(
          inArray(recipe.id, ids.slice(i, i + ID_CHUNK)),
          inArray(recipe.ownerUserId, members),
          isNull(recipe.expungedAt),
        ),
      )
      .all();
    for (const row of rows) owners.set(row.id, row.ownerUserId);
  }
  const now = new Date();
  const inserts = items
    .filter((item) => owners.has(item.recipeId))
    .map((item) =>
      db
        .insert(sharperPhoto)
        .values({
          recipeId: item.recipeId,
          ownerUserId: owners.get(item.recipeId) as string,
          imageHash: item.imageHash,
          photoUrl: item.photoUrl,
          pageUrl: item.pageUrl,
          state: "waiting" satisfies SharperPhotoState,
          nextTryAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing(),
    );
  const [first, ...rest] = inserts;
  if (first) await db.batch([first, ...rest]);
  return c.json({ noted: inserts.length });
});

// GET /api/sharper-photos/due: a few recipes the caller's device may work on now: waiting, due, not
// being fetched by another device, with photos on the plan and the owner's switch on.
sharperPhotoRoutes.get("/api/sharper-photos/due", async (c) => {
  const { db, household, impersonating } = c.var.signedIn;
  if (impersonating) return c.json({ due: [] });
  const plan = await householdEntitlements(db, household.householdId);
  if (!plan.images_enabled) return c.json({ due: [] });
  const members = await householdMembers(db, household.householdId);
  const now = new Date();
  const rows = await db
    .select({
      recipeId: sharperPhoto.recipeId,
      imageHash: sharperPhoto.imageHash,
      photoUrl: sharperPhoto.photoUrl,
      heldAt: sharperPhoto.heldAt,
    })
    .from(sharperPhoto)
    .innerJoin(user, eq(user.id, sharperPhoto.ownerUserId))
    .where(
      and(
        visible(members),
        eq(sharperPhoto.state, "waiting"),
        lte(sharperPhoto.nextTryAt, now),
        or(isNull(sharperPhoto.claimedUntil), lt(sharperPhoto.claimedUntil, now)),
        sql`coalesce(${user.sharperPhotosOff}, 0) = 0`,
      ),
    )
    .orderBy(sharperPhoto.nextTryAt)
    .limit(SHARPER_PHOTO_RULES.duePerRequest)
    .all();
  const due: SharperPhotoDue[] = rows.map((row) => ({
    recipeId: row.recipeId,
    imageHash: row.imageHash,
    // A photo the extension handed over is fetched from Fennl, not the website: never waits.
    site: row.heldAt ? `held:${row.recipeId}` : siteOf(row.photoUrl),
  }));
  return c.json({ due });
});

// GET /api/sharper-photos/:recipeId/photo: the server finds the recipe's photo (shared/sharperPhotos.ts,
// worker/sharperPhotos/find.ts) and answers its bytes, or 204 when there's none to be had now, having
// noted why. The recipe is the caller's device's to finish (POST .../done) for a few minutes.
sharperPhotoRoutes.get("/api/sharper-photos/:recipeId/photo", async (c) => {
  const { db, household, impersonating, userId } = c.var.signedIn;
  if (impersonating) return c.json({ error: "not_while_impersonating" }, 403);
  const plan = await householdEntitlements(db, household.householdId);
  if (!plan.images_enabled) return c.json({ error: "images_not_included" }, 403);
  if (
    !(await withinRateLimit(db, `sharper-photo:minute:${userId}`, {
      max: SHARPER_PHOTO_RULES.fetchesPerMinute,
      windowMs: 60_000,
    }))
  ) {
    return c.json({ error: "rate_limited" }, 429, { "retry-after": "60" });
  }
  const members = await householdMembers(db, household.householdId);
  const now = new Date();
  // Taken in one statement, so two devices never fetch the same one.
  const [row] = await db
    .update(sharperPhoto)
    .set({
      claimedUntil: new Date(now.getTime() + SHARPER_PHOTO_RULES.claimMs),
      tries: sql`${sharperPhoto.tries} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(sharperPhoto.recipeId, c.req.param("recipeId")),
        visible(members),
        eq(sharperPhoto.state, "waiting"),
        lte(sharperPhoto.nextTryAt, now),
        or(isNull(sharperPhoto.claimedUntil), lt(sharperPhoto.claimedUntil, now)),
      ),
    )
    .returning()
    .all();
  if (!row) return c.json({ error: "not_found" }, 404);

  // A photo the Chrome extension handed over (part 2): answered as it is, kept until done.
  if (row.heldAt) {
    const held = await c.env.IMAGES.get(`${SHARPER_HELD_PREFIX}${row.recipeId}`);
    if (held) {
      return new Response(held.body, {
        headers: {
          ...PHOTO_HEADERS,
          "content-type": held.httpMetadata?.contentType ?? "image/jpeg",
          "x-fennl-found": "browser",
        },
      });
    }
    await db
      .update(sharperPhoto)
      .set({
        state: "failed" satisfies SharperPhotoState,
        detail: "browser_gone",
        heldAt: null,
        claimedUntil: null,
        updatedAt: new Date(),
      })
      .where(eq(sharperPhoto.recipeId, row.recipeId));
    return c.body(null, 204);
  }

  // All of Fennl together asks one website only a couple of times a second: when it's had its
  // share, the device tries this recipe again in a moment (not counted as a try).
  if (
    c.env.SHARPER_PHOTOS_FETCH !== "off" &&
    !(await withinRateLimit(db, `sharper-site:${siteOf(row.photoUrl)}`, {
      max: SHARPER_PHOTO_RULES.siteFetchesPerSecond,
      windowMs: 1000,
    }))
  ) {
    await db
      .update(sharperPhoto)
      .set({
        claimedUntil: null,
        tries: sql`${sharperPhoto.tries} - 1`,
        nextTryAt: new Date(now.getTime() + SHARPER_PHOTO_RULES.siteGapMs),
      })
      .where(eq(sharperPhoto.recipeId, row.recipeId));
    return c.json({ error: "site_busy" }, 429, { "retry-after": "1" });
  }

  // Locally and in the browser tests, real websites are never reached: every site is taken to
  // turn Fennl's server away, so the photo is left for the extension.
  const found: Found =
    c.env.SHARPER_PHOTOS_FETCH === "off"
      ? { got: "refused", detail: "photo_refused", foundUrl: null }
      : await findSharperPhoto(row.photoUrl, row.pageUrl, ownHostsOf(c.req.url, c.env));
  if (found.got === "photo") {
    return new Response(found.bytes, {
      headers: { ...PHOTO_HEADERS, "content-type": found.contentType, "x-fennl-found": found.from },
    });
  }
  const done = { claimedUntil: null, updatedAt: new Date() };
  if (found.got === "later" && row.tries < SHARPER_PHOTO_RULES.maxTries) {
    await db
      .update(sharperPhoto)
      .set({
        ...done,
        detail: found.detail,
        nextTryAt: new Date(now.getTime() + SHARPER_PHOTO_RULES.retryAfterMs * row.tries),
      })
      .where(eq(sharperPhoto.recipeId, row.recipeId));
  } else {
    await db
      .update(sharperPhoto)
      .set({
        ...done,
        state: (found.got === "refused" ? "refused" : "failed") satisfies SharperPhotoState,
        detail: found.detail,
        foundUrl: found.got === "later" ? null : found.foundUrl,
      })
      .where(eq(sharperPhoto.recipeId, row.recipeId));
  }
  return c.body(null, 204);
});

/** What becomes of a recipe once its device is done with the photo. */
const stateAfter: Record<SharperPhotoResult, SharperPhotoState> = {
  replaced: "replaced",
  not_same: "kept",
  not_bigger: "kept",
  photo_gone: "kept",
  unusable: "failed",
};

// POST /api/sharper-photos/:recipeId/done {result}: the device put the photo in place, or kept
// Paprika's (not the same picture, not bigger, the cover isn't Paprika's any more, not usable).
sharperPhotoRoutes.post("/api/sharper-photos/:recipeId/done", async (c) => {
  const { db, household, impersonating } = c.var.signedIn;
  if (impersonating) return c.json({ error: "not_while_impersonating" }, 403);
  const body = (await c.req.json<unknown>().catch(() => null)) as { result?: unknown } | null;
  const result = body?.result;
  if (!(SHARPER_PHOTO_RESULTS as readonly unknown[]).includes(result)) {
    return c.json({ error: "invalid" }, 400);
  }
  const members = await householdMembers(db, household.householdId);
  const [row] = await db
    .update(sharperPhoto)
    .set({
      state: stateAfter[result as SharperPhotoResult],
      detail: result as SharperPhotoResult,
      claimedUntil: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(sharperPhoto.recipeId, c.req.param("recipeId")),
        visible(members),
        eq(sharperPhoto.state, "waiting"),
      ),
    )
    .returning({ recipeId: sharperPhoto.recipeId, heldAt: sharperPhoto.heldAt })
    .all();
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.heldAt) {
    await c.env.IMAGES.delete(`${SHARPER_HELD_PREFIX}${row.recipeId}`);
    await db
      .update(sharperPhoto)
      .set({ heldAt: null })
      .where(eq(sharperPhoto.recipeId, row.recipeId));
  }
  return c.json({ ok: true });
});
