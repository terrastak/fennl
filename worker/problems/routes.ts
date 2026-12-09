import { Hono } from "hono";
import {
  isBrowserProblemReport,
  kindOf,
  pageOf,
  PROBLEM_RULES,
  PROBLEM_SHOWS,
  type ProblemShow,
  type ProblemSource,
  type ProblemState,
  type ProblemsPage,
  type ProblemView,
} from "../../shared/problems";
import { inBackground } from "../account/events";
import { recordAdminAction } from "../admin/audit";
import { requireAdmin, type AdminContext } from "../admin/requireAdmin";
import { createAuth } from "../auth/auth";
import { database } from "../db/client";
import { withinRateLimit } from "../rateLimit";
import { recordProblem, sendDueProblemEmails } from "./record";
import { noteSiteCheck, serviceStatus } from "./services";

// POST /api/problems: what went wrong in someone's browser (H4). Signed in or not (a sign-in page
// can break too); the person is noted when signed in, for support, never while an admin acts as
// them. Always 204 for a well-formed report.
//
// The admin console's Records › Problems: the list with the services above it, opening one (marks
// it seen) and marking one fixed (it comes back, and emails, if it happens again).

export const problemRoutes = new Hono<{ Bindings: Env }>();

problemRoutes.post("/api/problems", async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  if (!isBrowserProblemReport(body)) return c.json({ error: "invalid_request" }, 400);
  const db = database(c.env.DB);
  let userId: string | null = null;
  if (c.req.header("cookie")) {
    const auth = await createAuth(c.env, c.req.raw);
    const session = await auth.api.getSession({ headers: c.req.raw.headers }).catch(() => null);
    if (session?.session.impersonatedBy) return c.body(null, 204);
    userId = session?.user.id ?? null;
  }
  const who = userId ?? `ip:${c.req.header("cf-connecting-ip") ?? "unknown"}`;
  await inBackground(
    c,
    (async () => {
      const limit = { max: PROBLEM_RULES.reportsPerHour, windowMs: 60 * 60_000 };
      if (!(await withinRateLimit(db, `problems:${who}`, limit))) return;
      const page = pageOf(body.page);
      const firstFrame =
        body.stack
          ?.split("\n")
          .find((l) => /\.(js|ts)/.test(l))
          ?.trim() ?? "";
      await recordProblem(db, {
        source: "browser",
        title:
          body.kind === "stuck"
            ? "Changes waiting on a device for 10 minutes"
            : kindOf(body.message),
        place: body.kind === "stuck" ? null : page,
        release: body.release,
        detail: [body.message, body.kind === "stuck" ? `Page: ${page}` : "", body.stack ?? ""]
          .filter(Boolean)
          .join("\n"),
        userId,
        ...(body.kind === "error" ? {} : { key: "browser-stuck" }),
        // The same error from another line of code is another kind.
        ...(body.kind === "error" && firstFrame
          ? { key: await keyOf(`browser|${kindOf(body.message)}|${page}|${kindOf(firstFrame)}`) }
          : {}),
      });
      await sendDueProblemEmails(db, c.env);
    })(),
    "Problem not recorded",
  );
  return c.body(null, 204);
});

async function keyOf(text: string) {
  const hash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
  return [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The site check from GitHub (H4): it reached the server and the database answered. */
problemRoutes.get("/api/site-check", async (c) => {
  const db = database(c.env.DB);
  await noteSiteCheck(db);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------------------------

export const adminProblemRoutes = new Hono<{
  Bindings: Env;
  Variables: { admin: AdminContext };
}>();

adminProblemRoutes.use("*", requireAdmin);

const DAY = 24 * 60 * 60 * 1000;

interface Row {
  fingerprint: string;
  source: ProblemSource;
  title: string;
  place: string | null;
  release: string | null;
  detail: string | null;
  first_seen_at: number;
  last_seen_at: number;
  count: number;
  opened_at: number;
  seen_at: number | null;
  fixed_at: number | null;
  emailed_at: number | null;
  recent: number;
  people_count: number;
}

function stateOf(row: Row): ProblemState {
  if (row.fixed_at !== null) return null;
  if (row.seen_at !== null && row.seen_at >= row.opened_at) return null;
  return row.opened_at > row.first_seen_at ? "back" : "new";
}

/** Open problems new or back since an admin last opened them. */
export async function newProblemCount(db: AdminContext["db"]): Promise<number> {
  const row = await db.$client
    .prepare(
      `select count(*) as n from problem
       where fixed_at is null and (seen_at is null or seen_at < opened_at)`,
    )
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** GET /api/admin/problems?show=open|fixed|all&days=7|30 */
adminProblemRoutes.get("/problems", async (c) => {
  const db = c.var.admin.db;
  const show: ProblemShow = (PROBLEM_SHOWS as readonly string[]).includes(c.req.query("show") ?? "")
    ? (c.req.query("show") as ProblemShow)
    : "open";
  const days = c.req.query("days") === "30" ? 30 : 7;
  const since = new Date(Date.now() - (days - 1) * DAY).toISOString().slice(0, 10);
  const where =
    show === "open"
      ? "where p.fixed_at is null"
      : show === "fixed"
        ? "where p.fixed_at is not null"
        : "";
  const { results } = await db.$client
    .prepare(
      `select p.*, coalesce((select sum(d.count) from problem_day d
           where d.fingerprint = p.fingerprint and d.day >= ?1), 0) as recent,
         (select count(*) from problem_person pp where pp.fingerprint = p.fingerprint) as people_count
       from problem p ${where} order by p.last_seen_at desc limit 200`,
    )
    .bind(since)
    .all<Row>();
  const people = await db.$client
    .prepare(
      `select pp.fingerprint, u.id, u.name from problem_person pp join user u on u.id = pp.user_id
       order by pp.last_seen_at desc`,
    )
    .all<{ fingerprint: string; id: string; name: string }>();
  const byProblem = new Map<string, { id: string; name: string }[]>();
  for (const p of people.results) {
    const list = byProblem.get(p.fingerprint) ?? [];
    if (list.length < 5) list.push({ id: p.id, name: p.name });
    byProblem.set(p.fingerprint, list);
  }
  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
  const problems: ProblemView[] = results.map((r) => ({
    fingerprint: r.fingerprint,
    source: r.source,
    title: r.title,
    place: r.place,
    release: r.release,
    detail: r.detail,
    firstSeenAt: new Date(r.first_seen_at).toISOString(),
    lastSeenAt: new Date(r.last_seen_at).toISOString(),
    count: r.count,
    recent: r.recent,
    people: byProblem.get(r.fingerprint) ?? [],
    peopleCount: r.people_count,
    state: stateOf(r),
    fixedAt: iso(r.fixed_at),
    emailedAt: iso(r.emailed_at),
  }));
  return c.json({ problems, services: await serviceStatus(db) } satisfies ProblemsPage);
});

/** GET /api/admin/problems/count: open problems new or back since last opened. */
adminProblemRoutes.get("/problems/count", async (c) =>
  c.json({ new: await newProblemCount(c.var.admin.db) }),
);

/** POST /api/admin/problems/:fingerprint/seen: opened in the console. Not audited. */
adminProblemRoutes.post("/problems/:fingerprint/seen", async (c) => {
  await c.var.admin.db.$client
    .prepare(`update problem set seen_at = ?2 where fingerprint = ?1`)
    .bind(c.req.param("fingerprint"), Date.now())
    .run();
  return c.body(null, 204);
});

/** POST /api/admin/problems/:fingerprint/fixed {fixed: boolean}: audited first. */
adminProblemRoutes.post("/problems/:fingerprint/fixed", async (c) => {
  const admin = c.var.admin;
  const fingerprint = c.req.param("fingerprint");
  const body = ((await c.req.json().catch(() => null)) ?? {}) as { fixed?: unknown };
  if (typeof body.fixed !== "boolean") return c.json({ error: "invalid_request" }, 400);
  const row = await admin.db.$client
    .prepare(`select title from problem where fingerprint = ?1`)
    .bind(fingerprint)
    .first<{ title: string }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  await recordAdminAction(
    c.env,
    {
      adminUserId: admin.userId,
      action: body.fixed ? "problem.fixed" : "problem.unfixed",
      details: { problem: fingerprint, title: row.title },
    },
    c.req.raw,
  );
  const now = Date.now();
  await admin.db.$client
    .prepare(`update problem set fixed_at = ?2, fixed_by = ?3, seen_at = ?4 where fingerprint = ?1`)
    .bind(fingerprint, body.fixed ? now : null, body.fixed ? admin.userId : null, now)
    .run();
  return c.body(null, 204);
});
