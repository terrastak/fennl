import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { gapDay } from "../../shared/readingRecord";
import { recordAdminAction } from "../admin/audit";
import { requireAdmin, type AdminContext } from "../admin/requireAdmin";
import { readingGapFixed } from "../db/schema";
import { patternKept, readingGapsView } from "./record";

// The admin console's Records › What Fennl can't read (U28, owner's choice 7 of part 2): the ways
// of writing Fennl couldn't read, the most seen first, with Mark fixed. Marking is recorded in the
// audit log first, without the words: the log is kept for good, and the words only a year.

export const adminReadingGapRoutes = new Hono<{
  Bindings: Env;
  Variables: { admin: AdminContext };
}>();

adminReadingGapRoutes.use("/reading-gaps", requireAdmin);
adminReadingGapRoutes.use("/reading-gaps/*", requireAdmin);

const DAY_MS = 24 * 60 * 60 * 1000;
const PATTERN_MAX = 80;

/** ?days=30 (60, 90); anything else is the whole year kept. */
function fromDayOf(days: string | undefined, now: number): string | null {
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 366) return null;
  return gapDay(now - (n - 1) * DAY_MS);
}

const release = () => (typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev");

/** A short reference to a way of writing for the log, never its words. */
async function patternRef(pattern: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pattern));
  return [...new Uint8Array(hash).slice(0, 6)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function patternOf(request: Request): Promise<string | null> {
  const body = (await request.json().catch(() => null)) as { pattern?: unknown } | null;
  const pattern = body?.pattern;
  if (typeof pattern !== "string" || !pattern || pattern.length > PATTERN_MAX) return null;
  return pattern;
}

adminReadingGapRoutes.get("/reading-gaps", async (c) => {
  const fromDay = fromDayOf(c.req.query("days"), Date.now());
  return c.json(await readingGapsView(c.var.admin.db, fromDay));
});

/** Marks a way of writing fixed (again: the mark moves to now). Answers the list. */
adminReadingGapRoutes.post("/reading-gaps/fixed", async (c) => {
  const admin = c.var.admin;
  const pattern = await patternOf(c.req.raw);
  if (!pattern) return c.json({ error: "invalid_pattern" }, 400);
  if (!(await patternKept(admin.db, pattern))) return c.json({ error: "not_found" }, 404);
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "reading_gap.fixed",
      details: { ref: await patternRef(pattern) },
    },
    c.req.raw,
  );
  const row = { pattern, fixedAt: new Date(), adminUserId: admin.userId, release: release() };
  await admin.db
    .insert(readingGapFixed)
    .values(row)
    .onConflictDoUpdate({
      target: readingGapFixed.pattern,
      set: { fixedAt: row.fixedAt, adminUserId: row.adminUserId, release: row.release },
    });
  return c.json(await readingGapsView(admin.db, fromDayOf(c.req.query("days"), Date.now())));
});

/** Takes back "fixed". Answers the list. */
adminReadingGapRoutes.delete("/reading-gaps/fixed", async (c) => {
  const admin = c.var.admin;
  const pattern = await patternOf(c.req.raw);
  if (!pattern) return c.json({ error: "invalid_pattern" }, 400);
  const mark = await admin.db
    .select({ pattern: readingGapFixed.pattern })
    .from(readingGapFixed)
    .where(eq(readingGapFixed.pattern, pattern))
    .get();
  if (!mark) return c.json({ error: "not_found" }, 404);
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: "reading_gap.unfixed",
      details: { ref: await patternRef(pattern) },
    },
    c.req.raw,
  );
  await admin.db.delete(readingGapFixed).where(eq(readingGapFixed.pattern, pattern));
  return c.json(await readingGapsView(admin.db, fromDayOf(c.req.query("days"), Date.now())));
});
