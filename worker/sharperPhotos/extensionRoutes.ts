import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { ABSOLUTE_MAX_IMAGE_BYTES, detectImageType } from "../../shared/images";
import {
  BROWSER_FAILURES,
  SHARPER_HELD_PREFIX,
  SHARPER_PHOTO_RULES,
  browserStart,
  webAddress,
  type BrowserFailure,
  type SharperPhotoForBrowser,
  type SharperPhotoState,
} from "../../shared/sharperPhotos";
import { readCapped } from "../body";
import { user } from "../db/auth-schema";
import { sharperPhoto } from "../db/schema";
import { householdEntitlements } from "../entitlements/entitlements";
import { requireExtension, type ExtensionEnv } from "../extension/routes";
import { withinRateLimit } from "../rateLimit";
import { householdMembers } from "../sync/push";
import { pagePhotoUrl } from "./find";

// Sharper photos, part 2 (U44, owner's choices 2026-12-05): a photo a site refused Fennl's server
// is fetched by the Chrome extension from the person's own Chrome, in the background, with its key
// (worker/extension/routes.ts). It hands the photo over; Fennl keeps it in R2 until a device has
// checked it's the same picture and bigger and put it in place (worker/sharperPhotos/routes.ts),
// exactly as in part 1. The extension never sees anything but the addresses Paprika kept.

export const sharperPhotoExtensionRoutes = new Hono<ExtensionEnv>();

sharperPhotoExtensionRoutes.use("/api/extension/sharper-photos", requireExtension);
sharperPhotoExtensionRoutes.use("/api/extension/sharper-photos/*", requireExtension);

const visible = (members: string[]) => inArray(sharperPhoto.ownerUserId, members);

/** The recipe, refused and handed to this household's extension a moment ago. */
const claimed = (recipeId: string, members: string[], now: Date) =>
  and(
    eq(sharperPhoto.recipeId, recipeId),
    visible(members),
    eq(sharperPhoto.state, "refused" satisfies SharperPhotoState),
    sql`${sharperPhoto.claimedUntil} > ${now.getTime()}`,
  );

async function withinPace(db: ExtensionEnv["Variables"]["extension"]["db"], userId: string) {
  return withinRateLimit(db, `sharper-photo:browser:${userId}`, {
    max: SHARPER_PHOTO_RULES.browserPerMinute,
    windowMs: 60_000,
  });
}

// GET /api/extension/sharper-photos: a few recipes whose photo a site refused Fennl's server, for
// the extension to fetch now, each its own for a few minutes. Ones given out too often with no
// answer are left first.
sharperPhotoExtensionRoutes.get("/api/extension/sharper-photos", async (c) => {
  const { db, household } = c.var.extension;
  const plan = await householdEntitlements(db, household.householdId);
  if (!plan.images_enabled) return c.json({ items: [] });
  const members = await householdMembers(db, household.householdId);
  const now = new Date();
  const free = or(isNull(sharperPhoto.claimedUntil), lt(sharperPhoto.claimedUntil, now));
  await db
    .update(sharperPhoto)
    .set({
      state: "failed" satisfies SharperPhotoState,
      detail: "browser_unreachable",
      claimedUntil: null,
      updatedAt: now,
    })
    .where(
      and(
        visible(members),
        eq(sharperPhoto.state, "refused"),
        free,
        sql`${sharperPhoto.browserTries} >= ${SHARPER_PHOTO_RULES.maxBrowserTries}`,
      ),
    );
  const candidates = await db
    .select({ recipeId: sharperPhoto.recipeId })
    .from(sharperPhoto)
    .innerJoin(user, eq(user.id, sharperPhoto.ownerUserId))
    .where(
      and(
        visible(members),
        eq(sharperPhoto.state, "refused"),
        free,
        sql`coalesce(${user.sharperPhotosOff}, 0) = 0`,
      ),
    )
    .orderBy(sharperPhoto.updatedAt)
    .limit(SHARPER_PHOTO_RULES.browserPerRequest)
    .all();
  if (candidates.length === 0) return c.json({ items: [] });
  // Taken in one statement, so two extensions never fetch the same one.
  const rows = await db
    .update(sharperPhoto)
    .set({
      claimedUntil: new Date(now.getTime() + SHARPER_PHOTO_RULES.browserClaimMs),
      browserTries: sql`${sharperPhoto.browserTries} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        inArray(
          sharperPhoto.recipeId,
          candidates.map((row) => row.recipeId),
        ),
        eq(sharperPhoto.state, "refused"),
        free,
      ),
    )
    .returning()
    .all();
  const items: SharperPhotoForBrowser[] = rows.map((row) => ({
    recipeId: row.recipeId,
    start: browserStart(row.detail, row.foundUrl),
    photoUrl: row.photoUrl,
    pageUrl: row.pageUrl,
    foundUrl: row.foundUrl,
  }));
  return c.json({ items });
});

// POST /api/extension/sharper-photos/:recipeId/photo: the photo, as the site gave it to the
// person's Chrome (the request's body). Kept until a device is done with it.
sharperPhotoExtensionRoutes.post("/api/extension/sharper-photos/:recipeId/photo", async (c) => {
  const { db, household, userId } = c.var.extension;
  if (!(await withinPace(db, userId))) return c.json({ error: "rate_limited" }, 429);
  const plan = await householdEntitlements(db, household.householdId);
  if (!plan.images_enabled) return c.json({ error: "images_not_included" }, 403);
  const members = await householdMembers(db, household.householdId);
  const recipeId = c.req.param("recipeId");
  const now = new Date();
  const row = await db
    .select({ recipeId: sharperPhoto.recipeId })
    .from(sharperPhoto)
    .where(claimed(recipeId, members, now))
    .get();
  if (!row) return c.json({ error: "not_found" }, 404);
  const bytes = await readCapped(c.req.raw, ABSOLUTE_MAX_IMAGE_BYTES);
  if (!bytes) return c.json({ error: "too_large" }, 413);
  const contentType = detectImageType(bytes);
  if (!contentType) return c.json({ error: "not_a_photo" }, 415);
  await c.env.IMAGES.put(`${SHARPER_HELD_PREFIX}${row.recipeId}`, bytes, {
    httpMetadata: { contentType },
  });
  const [kept] = await db
    .update(sharperPhoto)
    .set({
      state: "waiting" satisfies SharperPhotoState,
      detail: "browser",
      heldAt: now,
      nextTryAt: now,
      claimedUntil: null,
      updatedAt: now,
    })
    .where(claimed(recipeId, members, now))
    .returning({ recipeId: sharperPhoto.recipeId })
    .all();
  if (!kept) {
    // Taken back meanwhile (the claim ran out): not kept after all.
    await c.env.IMAGES.delete(`${SHARPER_HELD_PREFIX}${row.recipeId}`);
    return c.json({ error: "not_found" }, 404);
  }
  return c.json({ ok: true });
});

// POST /api/extension/sharper-photos/:recipeId/page {html, url}: the recipe's page as the person's
// Chrome got it; answers the photo it shows now ({photoUrl}, null when none), for the extension to
// fetch next.
sharperPhotoExtensionRoutes.post("/api/extension/sharper-photos/:recipeId/page", async (c) => {
  const { db, household, userId } = c.var.extension;
  if (!(await withinPace(db, userId))) return c.json({ error: "rate_limited" }, 429);
  const members = await householdMembers(db, household.householdId);
  const recipeId = c.req.param("recipeId");
  const now = new Date();
  const row = await db
    .select({ recipeId: sharperPhoto.recipeId, pageUrl: sharperPhoto.pageUrl })
    .from(sharperPhoto)
    .where(claimed(recipeId, members, now))
    .get();
  if (!row?.pageUrl) return c.json({ error: "not_found" }, 404);
  const raw = await readCapped(c.req.raw, SHARPER_PHOTO_RULES.pageBytes + 64 * 1024);
  if (!raw) return c.json({ error: "too_large" }, 413);
  let body: { html?: unknown; url?: unknown };
  try {
    body = JSON.parse(new TextDecoder().decode(raw)) as typeof body;
  } catch {
    return c.json({ error: "invalid" }, 400);
  }
  if (typeof body.html !== "string") return c.json({ error: "invalid" }, 400);
  // Where the page ended up after its redirects, for its photo's address; else the page's own.
  const base = webAddress(body.url) ?? row.pageUrl;
  const photoUrl = webAddress(pagePhotoUrl(body.html, base));
  await db
    .update(sharperPhoto)
    .set({ foundUrl: photoUrl, updatedAt: now })
    .where(eq(sharperPhoto.recipeId, row.recipeId));
  return c.json({ photoUrl });
});

// POST /api/extension/sharper-photos/:recipeId/failed {detail}: the person's Chrome couldn't have it
// either (refused, gone, or a page with no photo). Paprika's photo stays.
sharperPhotoExtensionRoutes.post("/api/extension/sharper-photos/:recipeId/failed", async (c) => {
  const { db, household } = c.var.extension;
  const body = (await c.req.json<unknown>().catch(() => null)) as { detail?: unknown } | null;
  if (!(BROWSER_FAILURES as readonly unknown[]).includes(body?.detail)) {
    return c.json({ error: "invalid" }, 400);
  }
  const members = await householdMembers(db, household.householdId);
  const now = new Date();
  const [row] = await db
    .update(sharperPhoto)
    .set({
      state: "failed" satisfies SharperPhotoState,
      detail: body?.detail as BrowserFailure,
      claimedUntil: null,
      updatedAt: now,
    })
    .where(claimed(c.req.param("recipeId"), members, now))
    .returning({ recipeId: sharperPhoto.recipeId })
    .all();
  if (!row) return c.json({ error: "not_found" }, 404);
  return c.json({ ok: true });
});
