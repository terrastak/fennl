import { Hono } from "hono";
import { isSharedFileReason, SHARED_FILE_RULES } from "../../shared/sharedFiles";
import { readCapped } from "../body";
import { sharedFile } from "../db/schema";
import { requireHousehold, type SignedIn } from "../household/requireHousehold";
import { withinRateLimit } from "../rateLimit";

// POST /api/shared-files?name=&reason=&app= (U55 part 1, owner's choices 2026-12-08): a file
// Fennl couldn't read, sent by the person with Send it so Fennl's team can add its kind. The raw
// file is the body. Kept privately in R2 (never counted as photos) until an admin deletes it,
// with no time limit; every plan; about 10 a day and 50 MB a file (sanity caps, not plan limits).
// Refused while an admin acts as someone: it's the person's own choice to share.

export const sharedFileRoutes = new Hono<{ Bindings: Env; Variables: { signedIn: SignedIn } }>();

sharedFileRoutes.use("/api/shared-files", requireHousehold);

const DAILY = { max: SHARED_FILE_RULES.perDay, windowMs: 24 * 60 * 60_000 };

/** Where a shared file is kept in the IMAGES bucket (the photo reconcile job leaves it alone). */
export const sharedFileKey = (userId: string, id: string) => `shared-files/${userId}/${id}`;

/** A query value as plain one-line text, at most `max` characters, or null. */
function plain(value: string | undefined, max: number): string | null {
  const text = [...(value ?? "")]
    .map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch))
    .join("")
    .trim();
  return text ? text.slice(0, max) : null;
}

sharedFileRoutes.post("/api/shared-files", async (c) => {
  const signedIn = c.var.signedIn;
  if (signedIn.impersonating) return c.json({ error: "not_while_impersonating" }, 403);
  const name = plain(c.req.query("name"), SHARED_FILE_RULES.nameChars);
  const reason = c.req.query("reason") ?? "";
  if (!name || !isSharedFileReason(reason)) return c.json({ error: "invalid_request" }, 400);
  const declared = Number(c.req.header("content-length"));
  if (Number.isFinite(declared) && declared > SHARED_FILE_RULES.maxBytes) {
    return c.json({ error: "too_large" }, 413);
  }
  if (!(await withinRateLimit(signedIn.db, `shared-files:${signedIn.userId}`, DAILY))) {
    return c.json({ error: "too_many" }, 429);
  }
  const bytes = await readCapped(c.req.raw, SHARED_FILE_RULES.maxBytes);
  if (!bytes) return c.json({ error: "too_large" }, 413);
  if (bytes.byteLength === 0) return c.json({ error: "empty" }, 400);

  const id = crypto.randomUUID();
  const key = sharedFileKey(signedIn.userId, id);
  const contentType = plain(c.req.header("content-type"), 120);
  await c.env.IMAGES.put(key, bytes, {
    httpMetadata: { contentType: "application/octet-stream" },
  });
  await signedIn.db.insert(sharedFile).values({
    id,
    userId: signedIn.userId,
    fileName: name,
    contentType,
    bytes: bytes.byteLength,
    reason,
    appName: plain(c.req.query("app"), SHARED_FILE_RULES.appChars),
    r2Key: key,
    createdAt: new Date(),
  });
  return c.json({ id }, 201);
});
