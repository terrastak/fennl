import { and, eq, isNull, lt, or } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { isDeviceId } from "../../shared/devices";
import type { LimitRefusedDetails } from "../../shared/accountEvents";
import { inBackground, recordLimitRefusals } from "../account/events";
import {
  SYNC_RULES,
  checkChange,
  checkPushEnvelope,
  parseCursors,
  schemaVersionProblem,
  type ChangeResult,
  type PullResponse,
  type PushResponse,
  type SyncChange,
  type SyncError,
} from "../../shared/sync";
import type { Database } from "../db/client";
import { device } from "../db/schema";
import { householdEntitlements } from "../entitlements/entitlements";
import { requireHousehold, type SignedIn } from "../household/requireHousehold";
import { markImportsSaved } from "../import/jobs";
import { householdPhotos, householdUsage, usageWithLimits } from "../limits/usage";
import { withinRateLimit } from "../rateLimit";
import { serverTimes, type DeviceClock } from "./clock";
import { oneRecipe, recipeOverview } from "./overview";
import { pullChanges } from "./pull";
import { applyChanges } from "./push";

// Sending and fetching recipe changes (phase C3). Both need a signed-in person (requireHousehold)
// on a registered, active device (phase B6). An admin acting as someone (phase C12) has no
// device: their changes go straight to the server.

type SyncEnv = { Bindings: Env; Variables: { signedIn: SignedIn } };

export const syncRoutes = new Hono<SyncEnv>();

syncRoutes.use("/api/sync/*", requireHousehold);

const STATUS: Record<SyncError, 400 | 403 | 409 | 413 | 429> = {
  invalid_request: 400,
  device_not_registered: 403,
  device_revoked: 403,
  offline_not_allowed: 403,
  upgrade_required: 409,
  server_behind: 409,
  too_many_changes: 413,
  too_large: 413,
  too_many_requests: 429,
};

/** A device stuck in a loop (H1): each device's pushes, and its pulls, counted by the minute. */
async function tooManyRequests(c: Context<SyncEnv>, kind: "push" | "pull", deviceId: unknown) {
  const { db, userId, impersonating } = c.var.signedIn;
  if (impersonating) return false;
  return !(await withinRateLimit(db, `sync-${kind}:${userId}:${String(deviceId)}`, {
    max: SYNC_RULES.requestsPerMinute,
    windowMs: 60_000,
  }));
}

function refuse(c: Context<SyncEnv>, error: SyncError, extra: Record<string, unknown> = {}) {
  return c.json({ error, ...extra }, STATUS[error]);
}

/**
 * Whether this browser may sync for the caller (registered, and not signed out or replaced), and
 * its latest synced change (see worker/sync/clock.ts).
 */
async function checkDevice(
  db: Database,
  signedIn: SignedIn,
  deviceId: unknown,
): Promise<{ problem: SyncError } | { problem: null; clock: DeviceClock | null }> {
  if (signedIn.impersonating) return { problem: null, clock: null };
  if (!isDeviceId(deviceId)) return { problem: "invalid_request" };
  const row = await db
    .select({
      revokedAt: device.revokedAt,
      lastChangeAt: device.lastChangeAt,
      lastChangeTime: device.lastChangeTime,
    })
    .from(device)
    .where(and(eq(device.userId, signedIn.userId), eq(device.id, deviceId)))
    .get();
  if (!row) return { problem: "device_not_registered" };
  if (row.revokedAt) return { problem: "device_revoked" };
  const clock =
    row.lastChangeAt === null || row.lastChangeTime === null
      ? null
      : { changedAt: row.lastChangeAt, time: row.lastChangeTime };
  return { problem: null, clock };
}

syncRoutes.post("/api/sync/push", async (c) => {
  const signedIn = c.var.signedIn;
  const length = Number(c.req.header("content-length") ?? 0);
  if (length > SYNC_RULES.pushBytes) return refuse(c, "too_large", { max: SYNC_RULES.pushBytes });
  const text = await c.req.text();
  if (new TextEncoder().encode(text).length > SYNC_RULES.pushBytes) {
    return refuse(c, "too_large", { max: SYNC_RULES.pushBytes });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return refuse(c, "invalid_request");
  }
  const envelope = checkPushEnvelope(body);
  if (!envelope.ok) return refuse(c, "invalid_request");
  const push = envelope.value;

  const version = schemaVersionProblem(push.schemaVersion);
  if (version) return refuse(c, version);
  const checked = await checkDevice(signedIn.db, signedIn, push.deviceId);
  if (checked.problem) return refuse(c, checked.problem);
  if (await tooManyRequests(c, "push", push.deviceId)) return refuse(c, "too_many_requests");
  if (push.changes.length > SYNC_RULES.changesPerPush) {
    return refuse(c, "too_many_changes", { max: SYNC_RULES.changesPerPush });
  }

  const results: (ChangeResult | null)[] = [];
  const accepted: { index: number; change: SyncChange }[] = [];
  push.changes.forEach((raw, index) => {
    const change = checkChange(raw);
    if (!change.ok) {
      results[index] = { status: "rejected", reason: "invalid", issues: change.issues };
      return;
    }
    results[index] = null;
    accepted.push({ index, change: change.value });
  });
  // Each change on the server's clock: the device's clock may be off, but by the same amount
  // when it made the change as when it sent the push. Never later than now, except to keep
  // after this device's previous change (worker/sync/clock.ts).
  const now = Date.now();
  const clock = serverTimes(
    accepted.map((a) => a.change.changedAt),
    push.sentAt,
    now,
    checked.clock,
  );
  const valid = accepted.map((a, i) => ({ ...a, time: clock.times[i] as number }));

  // Free saves go to the server as they happen; a push of old changes is an offline queue,
  // which needs offline editing (CLAUDE.md, "Write paths"). An admin acting as someone always
  // saves straight to the server (phase C12).
  const plan = await householdEntitlements(signedIn.db, signedIn.household.householdId);
  const queueAllowed = plan.offline_enabled && !signedIn.impersonating;
  if (!queueAllowed && valid.some((v) => now - v.time > SYNC_RULES.freeChangeAgeMs)) {
    return refuse(c, "offline_not_allowed");
  }

  const householdId = signedIn.household.householdId;
  const refusals: LimitRefusedDetails[] = [];
  const historyFull: string[] = [];
  const applied = await applyChanges(
    signedIn.db,
    { userId: signedIn.userId, householdId },
    valid.map((v) => v.change),
    valid.map((v) => v.time),
    now,
    {
      maxRecipes: plan.max_recipes,
      maxTextBytes: plan.max_text_bytes,
      maxRecipeBytes: plan.max_recipe_bytes,
      maxPhotosPerRecipe: plan.max_photos_per_recipe,
      structuredImports: plan.import_structured_enabled,
      historyKept: plan.history_versions_kept,
    },
    (refusal) => refusals.push({ ...refusal, origin: "server" }),
    (recipeId) => historyFull.push(recipeId),
  );
  // Refused for a limit (U15): one line per limit for the admin console, never while acting.
  if (refusals.length > 0 && !signedIn.impersonating) {
    await inBackground(c, recordLimitRefusals(signedIn.db, signedIn.userId, refusals, now));
  }
  valid.forEach((v, i) => {
    results[v.index] = applied[i] ?? { status: "rejected", reason: "failed" };
  });
  // A recipe made from an import draft (phase E4): the draft is now saved.
  await markImportsSaved(
    signedIn.db,
    signedIn.userId,
    valid.flatMap((v, i) =>
      v.change.kind === "recipe" &&
      v.change.create?.import?.importJobId &&
      applied[i]?.status === "applied"
        ? [{ importJobId: v.change.create.import.importJobId, recipeId: v.change.id }]
        : [],
    ),
  );
  if (clock.latest && !signedIn.impersonating) {
    // Only ever moves forward, even if two pushes from this device cross.
    await signedIn.db
      .update(device)
      .set({ lastChangeAt: clock.latest.changedAt, lastChangeTime: clock.latest.time })
      .where(
        and(
          eq(device.userId, signedIn.userId),
          eq(device.id, push.deviceId),
          or(isNull(device.lastChangeAt), lt(device.lastChangeAt, clock.latest.changedAt)),
        ),
      )
      .run();
  }
  const [counts, photos] = await Promise.all([
    householdUsage(signedIn.db, householdId),
    householdPhotos(signedIn.db, householdId),
  ]);
  const response: PushResponse = {
    results: results as ChangeResult[],
    usage: usageWithLimits(counts, plan, photos),
    // Told only where the person can see the history (Premium); Free keeps it all the same.
    ...(historyFull.length > 0 && plan.history_enabled ? { historyFull } : {}),
  };
  return c.json(response);
});

syncRoutes.get("/api/sync/pull", async (c) => {
  const signedIn = c.var.signedIn;
  const schemaVersion = Number(c.req.query("schemaVersion"));
  if (!Number.isSafeInteger(schemaVersion)) return refuse(c, "invalid_request");
  const version = schemaVersionProblem(schemaVersion);
  if (version) return refuse(c, version);
  const checked = await checkDevice(signedIn.db, signedIn, c.req.query("deviceId"));
  if (checked.problem) return refuse(c, checked.problem);
  if (await tooManyRequests(c, "pull", c.req.query("deviceId"))) {
    return refuse(c, "too_many_requests");
  }
  // Usage (H4): a device fetching changes is in use; noted at most every 10 minutes.
  if (!signedIn.impersonating) {
    await signedIn.db.$client
      .prepare(
        `update device set last_seen_at = ?3 where user_id = ?1 and id = ?2
           and last_seen_at < ?3 - 600000`,
      )
      .bind(signedIn.userId, c.req.query("deviceId"), Date.now())
      .run();
  }
  const since = parseCursors(c.req.query("since"));
  if (!since) return refuse(c, "invalid_request");
  const householdId = signedIn.household.householdId;
  const [page, plan, counts, photos] = await Promise.all([
    pullChanges(
      signedIn.db,
      householdId,
      signedIn.userId,
      since,
      c.req.query("size") === "large" ? SYNC_RULES.pullLargeScale : 1,
    ),
    householdEntitlements(signedIn.db, householdId),
    householdUsage(signedIn.db, householdId),
    householdPhotos(signedIn.db, householdId),
  ]);
  const response: PullResponse = { ...page, usage: usageWithLimits(counts, plan, photos) };
  return c.json(response);
});

/**
 * The checks a fetch makes (schema version, an active device, not too many fetches), for the two
 * fetches below; a refusal, or null.
 */
async function fetchProblem(c: Context<SyncEnv>): Promise<Response | null> {
  const signedIn = c.var.signedIn;
  const schemaVersion = Number(c.req.query("schemaVersion"));
  if (!Number.isSafeInteger(schemaVersion)) return refuse(c, "invalid_request");
  const version = schemaVersionProblem(schemaVersion);
  if (version) return refuse(c, version);
  const checked = await checkDevice(signedIn.db, signedIn, c.req.query("deviceId"));
  if (checked.problem) return refuse(c, checked.problem);
  if (await tooManyRequests(c, "pull", c.req.query("deviceId"))) {
    return refuse(c, "too_many_requests");
  }
  return null;
}

// The whole recipe list at once, for a device whose first download is under way (2026-12-14).
// Asked for as the app starts, before this browser is registered as a device (that's under way
// at the same moment), so only the signed-in session is checked: it's the person's own list,
// and nothing can be changed or opened from it until the device check has passed.
syncRoutes.get("/api/sync/overview", async (c) => {
  const signedIn = c.var.signedIn;
  const schemaVersion = Number(c.req.query("schemaVersion"));
  if (!Number.isSafeInteger(schemaVersion)) return refuse(c, "invalid_request");
  const version = schemaVersionProblem(schemaVersion);
  if (version) return refuse(c, version);
  if (await tooManyRequests(c, "pull", "overview")) return refuse(c, "too_many_requests");
  return c.json(await recipeOverview(signedIn.db, signedIn.household.householdId, signedIn.userId));
});

// One recipe opened before the first download reached it (2026-12-14).
syncRoutes.get("/api/sync/recipe/:id", async (c) => {
  const problem = await fetchProblem(c);
  if (problem) return problem;
  const signedIn = c.var.signedIn;
  const found = await oneRecipe(
    signedIn.db,
    signedIn.household.householdId,
    signedIn.userId,
    c.req.param("id"),
  );
  if (!found) return c.json({ error: "not_found" }, 404);
  return c.json(found);
});
