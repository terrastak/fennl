import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { SHARPER_HELD_PREFIX } from "../../shared/sharperPhotos";
import type { Database } from "../db/client";
import { sharperPhoto } from "../db/schema";

// Photos the Chrome extension handed over (U44 part 2) wait in R2 until a device is done with
// them (POST /api/sharper-photos/:id/done removes them). The hourly job removes the rest: those
// whose recipe was deleted for good, or whose owner's account went, so nothing is kept for
// nobody. An hour old at least, so one being handed over now is never caught.

/** Removes held photos nothing waits for; answers how many. */
export async function removeHeldSharperPhotos(
  db: Database,
  bucket: R2Bucket,
  now = Date.now(),
): Promise<number> {
  const keys: { key: string; recipeId: string }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const listed = await bucket.list({
      prefix: SHARPER_HELD_PREFIX,
      limit: 1000,
      ...(cursor ? { cursor } : {}),
    });
    for (const object of listed.objects) {
      const recipeId = object.key.slice(SHARPER_HELD_PREFIX.length);
      if (recipeId && object.uploaded.getTime() < now - 60 * 60 * 1000) {
        keys.push({ key: object.key, recipeId });
      }
    }
    if (!listed.truncated) break;
    cursor = listed.cursor;
  }
  if (keys.length === 0) return 0;
  const waiting = new Set<string>();
  const ids = keys.map((k) => k.recipeId);
  for (let i = 0; i < ids.length; i += 90) {
    const rows = await db
      .select({ recipeId: sharperPhoto.recipeId })
      .from(sharperPhoto)
      .where(
        and(
          inArray(sharperPhoto.recipeId, ids.slice(i, i + 90)),
          eq(sharperPhoto.state, "waiting"),
          isNotNull(sharperPhoto.heldAt),
        ),
      )
      .all();
    for (const row of rows) waiting.add(row.recipeId);
  }
  const done = keys.filter((k) => !waiting.has(k.recipeId)).map((k) => k.key);
  for (let i = 0; i < done.length; i += 1000) await bucket.delete(done.slice(i, i + 1000));
  return done.length;
}
