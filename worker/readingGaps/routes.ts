import { Hono } from "hono";
import { isReadingGapReport } from "../../shared/readingRecord";
import { inBackground } from "../account/events";
import { requireHousehold, type SignedIn } from "../household/requireHousehold";
import { withinRateLimit } from "../rateLimit";
import { recordReadingGaps } from "./record";

// POST /api/reading-gaps {release, gaps: [{wording, reason, list}]} (U28, owner's choice 7 of
// part 2): the wordings Fennl couldn't read in a recipe saved with Done or imported. Kept without
// who sent them: the person is known here only to check they're signed in and for the rate limit.
// Always answers 204 for a well-formed report, kept or not; nothing is kept while acting.

export const readingGapRoutes = new Hono<{ Bindings: Env; Variables: { signedIn: SignedIn } }>();

readingGapRoutes.use("/api/reading-gaps", requireHousehold);

/** Reports a person may send; more are dropped (the app sends at most 20 a minute). */
const REPORT_LIMIT = { max: 30, windowMs: 60_000 };
/** And a day (a sanity cap: 10,000 wordings, far more than a big Paprika library). */
const DAILY_LIMIT = { max: 200, windowMs: 24 * 60 * 60_000 };

readingGapRoutes.post("/api/reading-gaps", async (c) => {
  const signedIn = c.var.signedIn;
  const body: unknown = await c.req.json().catch(() => null);
  if (!isReadingGapReport(body)) return c.json({ error: "invalid_request" }, 400);
  if (signedIn.impersonating) return c.body(null, 204);
  await inBackground(
    c,
    (async () => {
      if (!(await withinRateLimit(signedIn.db, `reading-gaps:${signedIn.userId}`, REPORT_LIMIT))) {
        return;
      }
      const daily = `reading-gaps-day:${signedIn.userId}`;
      if (!(await withinRateLimit(signedIn.db, daily, DAILY_LIMIT))) return;
      await recordReadingGaps(signedIn.db, body.gaps, body.release);
    })(),
    "Reading gaps not recorded",
  );
  return c.body(null, 204);
});
