import { Hono } from "hono";
import { isFeatureReport, USAGE_RULES, type UsagePage } from "../../shared/usage";
import { inBackground } from "../account/events";
import { requireAdmin, type AdminContext } from "../admin/requireAdmin";
import { requireHousehold, type SignedIn } from "../household/requireHousehold";
import { withinRateLimit } from "../rateLimit";
import { countFeatures, usagePage } from "./usage";

// POST /api/usage/features {counts}: the features the app saw used (H4), counted by day with
// nothing about who or which recipe; the person is known here only for the rate limit. Nothing
// is counted while an admin acts as someone. Always 204 for a well-formed report.
//
// GET /api/admin/usage?days=30|90: Records › Usage.

export const usageRoutes = new Hono<{ Bindings: Env; Variables: { signedIn: SignedIn } }>();

usageRoutes.use("/api/usage/*", requireHousehold);

usageRoutes.post("/api/usage/features", async (c) => {
  const signedIn = c.var.signedIn;
  const body: unknown = await c.req.json().catch(() => null);
  if (!isFeatureReport(body)) return c.json({ error: "invalid_request" }, 400);
  if (signedIn.impersonating) return c.body(null, 204);
  await inBackground(
    c,
    (async () => {
      const limit = { max: USAGE_RULES.reportsPerHour, windowMs: 60 * 60_000 };
      if (!(await withinRateLimit(signedIn.db, `usage:${signedIn.userId}`, limit))) return;
      await countFeatures(signedIn.db, body);
    })(),
    "Features used not counted",
  );
  return c.body(null, 204);
});

export const adminUsageRoutes = new Hono<{ Bindings: Env; Variables: { admin: AdminContext } }>();

adminUsageRoutes.use("*", requireAdmin);

adminUsageRoutes.get("/usage", async (c) => {
  const days = c.req.query("days") === "90" ? 90 : 30;
  return c.json((await usagePage(c.var.admin.db, days)) satisfies UsagePage);
});
