import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { isColorScheme } from "../shared/appearance";
import { isPrintOptions } from "../shared/print";
import { isExtensionAi } from "../shared/extension";
import { isListColumns } from "../shared/listColumns";
import { isListViewDefaults } from "../shared/listView";
import { isQuickSearchList } from "../shared/quickSearches";
import { isUnitSystem } from "../shared/scale";
import { isStepIngredients } from "../shared/stepAmounts";
import { healthStatus } from "../shared/health";
import { inBackground, recordFailedSignInFrom, removeOldAccountEvents } from "./account/events";
import {
  passwordWaitUntil,
  RESET_ANSWER,
  resetEmailAllowed,
  settleSignInAttempt,
  typedEmail,
} from "./account/signInLimits";
import { markResetLinkUsed } from "./email/links";
import { removeUnverifiedAccounts } from "./account/purge";
import { deleteDueAccounts } from "./account/deletion";
import { deletionRoutes } from "./account/deletionRoutes";
import { accountRoutes } from "./account/routes";
import { signUpRoutes, withSignUpProof } from "./account/signUpRoutes";
import { adminAiRoutes } from "./ai/adminRoutes";
import { aiRoutes } from "./ai/routes";
import { adminAccountRoutes } from "./admin/accountRoutes";
import { adminAttentionRoutes } from "./admin/attentionRoutes";
import { adminSafetyRoutes } from "./admin/safetyRoutes";
import { backupsHour, checkBackups, isBackupCheckRun } from "./backups/check";
import { adminBackupRoutes } from "./backups/routes";
import { kindOf } from "../shared/problems";
import { recordProblem, removeOldProblems, sendDueProblemEmails } from "./problems/record";
import { captureServerProblems } from "./problems/capture";
import { adminProblemRoutes, problemRoutes } from "./problems/routes";
import { checkServiceLimits } from "./problems/services";
import { adminUsageRoutes, usageRoutes } from "./usage/routes";
import { saveDatabaseDay } from "./problems/database";
import { checkAiModels } from "./ai/modelWatch";
import { saveUsageDay } from "./usage/usage";
import { accountNames } from "./admin/accounts";
import { passedAccess } from "./admin/access";
import { adminAreaAllowedOn, isAdminPath, isStaticFile, onAdminHost } from "./admin/area";
import { recentAdminActions } from "./admin/audit";
import { impersonationOf, impersonationRoutes } from "./admin/impersonation";
import { accessContext, checkAdmin, passkeyCount, requireAdmin } from "./admin/requireAdmin";
import { createAuth, signInMethods } from "./auth/auth";
import { adminCodeRoutes, codeRoutes } from "./codes/routes";
import { deviceRoutes } from "./devices/routes";
import { adminFeedbackRoutes, feedbackRoutes } from "./feedback/routes";
import { database, databaseStatus } from "./db/client";
import { passkey, user } from "./db/schema";
import { createEmailSender } from "./email/email";
import { removeOldEmailMessages } from "./email/delivery";
import { removeUnconfirmedInviteRequests } from "./site/inviteRequests";
import { devOutbox } from "./email/outbox";
import { emailRoutes } from "./email/routes";
import { householdEntitlements } from "./entitlements/entitlements";
import { householdSummary } from "./household/household";
import { photoGracePeriods } from "./images/grace";
import {
  isReconcileRun,
  markUnusedImages,
  purgeDeletedImages,
  reconcileImages,
} from "./images/housekeeping";
import { imageRoutes } from "./images/routes";
import { limitRoutes } from "./limits/routes";
import { requireHousehold } from "./household/requireHousehold";
import { readSetting } from "./settings/settings";
import { syncRoutes } from "./sync/routes";
import { expungeOldTrash, trashRoutes } from "./sync/trash";
import { testSetupRoutes } from "./dev/testSetup";
import { exportRoutes } from "./export/export";
import { extensionLinkRoutes, extensionRoutes } from "./extension/routes";
import { duplicateRoutes } from "./duplicates/routes";
import { savedSearchRoutes } from "./savedSearches/routes";
import { sharperPhotoExtensionRoutes } from "./sharperPhotos/extensionRoutes";
import { removeHeldSharperPhotos } from "./sharperPhotos/held";
import { sharperPhotoRoutes } from "./sharperPhotos/routes";
import { draftRoutes } from "./drafts/routes";
import { removeImportPhotos, removeOldImportJobs } from "./import/jobs";
import { removeOldOutcomes } from "./ai/outcomes";
import { importRoutes } from "./import/routes";
import { versionRoutes } from "./versions/routes";
import { arrangeRoutes } from "./images/arrange";
import { pushRoutes } from "./push/routes";
import { adminReadingGapRoutes } from "./readingGaps/adminRoutes";
import { removeOldReadingGaps } from "./readingGaps/record";
import { readingGapRoutes } from "./readingGaps/routes";
import { adminSharedFileRoutes } from "./sharedFiles/adminRoutes";
import { sharedFileRoutes } from "./sharedFiles/routes";
import { familyRoutes } from "./family/routes";
import { adminInviteRequestRoutes } from "./site/inviteRequests";
import { siteMiddleware } from "./site/site";
import {
  deliverTimerAlerts,
  removeOldTimerAlerts,
  type TimerAlertMessage,
} from "./push/timerAlerts";

// Every request reaches this Worker first (run_worker_first in wrangler.jsonc). It answers /api/*,
// keeps the admin area to its own address, and hands everything else to the built files.
export const app = new Hono<{ Bindings: Env }>();

// Problems (H4): requests the server couldn't answer are recorded (worker/problems/capture.ts).
const RELEASE = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
captureServerProblems(app, RELEASE);

/** The app's "Page not found" screen, with a real 404 status. */
async function appNotFound(c: Context<{ Bindings: Env }>) {
  const page = await c.env.ASSETS.fetch(new Request(new URL("/", c.req.url)));
  return new Response(page.body, { status: 404, headers: page.headers });
}

// The front page (U57, worker/site/site.ts): everything on its own address, and /site in previews
// and locally. Hidden behind Cloudflare Access until SITE_PUBLIC is "true".
app.use("*", siteMiddleware);

// Where the admin area may appear (worker/admin/area.ts).
app.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  const path = url.pathname;
  if (isAdminPath(path) && !adminAreaAllowedOn(c.env, url)) {
    return path.startsWith("/api/") ? c.json({ error: "not_found" }, 404) : appNotFound(c);
  }
  if (onAdminHost(c.env, url)) {
    // The admin address serves the admin console and the APIs it needs. The app itself (its
    // pages and APIs) only for an admin acting as someone (phase C12), so that runs behind
    // Cloudflare Access, with its own cookies and browser storage, apart from the app's address.
    const consoleApi =
      path === "/api/health" || path.startsWith("/api/admin/") || path.startsWith("/api/auth/");
    const appApi = path.startsWith("/api/") && !consoleApi;
    const appPage = !path.startsWith("/api/") && !isAdminPath(path) && !isStaticFile(path);
    if ((appApi || appPage) && !(await impersonationOf(c.env, c.req.raw))) {
      return appApi ? c.json({ error: "not_found" }, 404) : c.redirect("/admin", 302);
    }
  }
  await next();
});

// Ending "act as this user" (phase C12): before the admin routes, since the session making the
// request is the person's, not the admin's.
app.route("/", impersonationRoutes);

app.get("/api/health", async (c) => {
  const health = healthStatus(await databaseStatus(database(c.env.DB)));
  return c.json(health, health.status === "ok" ? 200 : 503);
});

// Which build the server runs, so an open app can tell when a newer release is live (phase C4).
// Tests run without a build, so there's no version there.
app.get("/api/version", (c) =>
  c.json({ version: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev" }),
);

// Better Auth's household (organization) endpoints stay closed until sharing is built (phase G1):
// people must not create, delete, rename or switch households on their own.
app.all("/api/auth/organization/*", (c) => c.json({ error: "not_found" }, 404));

// Better Auth's admin endpoints (set-role, impersonate, ban...) are never reachable from outside.
// The admin role is granted only by a database command; Fennl's own /api/admin routes call the
// plugin from the server when a tool needs it (phases B7 and C12).
app.all("/api/auth/admin/*", (c) => c.json({ error: "not_found" }, 404));

// Passkeys belong to the admin area: past Cloudflare Access, and registration only for admins.
// An admin without any passkey may register a first one from a password session (to set up
// the account); after that, adding one needs a passkey session.
app.all("/api/auth/passkey/*", async (c, next) => {
  const path = new URL(c.req.url).pathname.replace("/api/auth/passkey/", "");
  if (!(await passedAccess(c.req.raw, c.env, accessContext(c)))) {
    return c.json({ error: "access_required" }, 403);
  }
  if (path === "generate-authenticate-options" || path === "verify-authentication") {
    return next();
  }
  if (path === "generate-register-options" || path === "verify-registration") {
    const auth = await createAuth(c.env, c.req.raw);
    const result = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!result) return c.json({ error: "signed_out" }, 401);
    if (result.user.role !== "admin") return c.json({ error: "not_admin" }, 403);
    if (result.session.authMethod !== "passkey") {
      const db = database(c.env.DB);
      if ((await passkeyCount(db, result.user.id)) > 0) {
        return c.json({ error: "passkey_required" }, 403);
      }
    }
    return next();
  }
  // Listing, renaming and deleting passkeys: full admin checks.
  const check = await checkAdmin(c.req.raw, c.env, accessContext(c));
  if (!check.ok) return c.json(check.body, check.status);
  return next();
});

// Sign-up, sign-in, sign-out, sessions, email verification and password reset (Better Auth).
app.on(["GET", "POST"], "/api/auth/*", async (c) => {
  const auth = await createAuth(c.env, c.req.raw);
  const path = new URL(c.req.url).pathname;
  // An admin acting as someone (phase C12) may sign out (which ends it), and nothing else here:
  // passwords, email and the account itself are the console's, with its own checks.
  if (
    c.req.method === "POST" &&
    path !== "/api/auth/sign-out" &&
    c.req.header("cookie") &&
    (await impersonationOf(c.env, c.req.raw))
  ) {
    return c.json({ error: "not_while_impersonating" }, 403);
  }
  // "Check your email" needs the proof given with a sign-up or an unverified sign-in (U14).
  const url = new URL(c.req.url);
  const signUpOrIn = path === "/api/auth/sign-up/email" || path === "/api/auth/sign-in/email";
  const copy = path === "/api/auth/sign-in/email" ? c.req.raw.clone() : null;
  const attempt = copy?.clone() ?? null;
  const settle = copy?.clone() ?? null;
  // H1: an address with 5 wrong passwords in 15 minutes waits 15 minutes before trying a password
  // again, wherever the attempt comes from; reset emails to one address, 5 an hour.
  const db = database(c.env.DB);
  if (copy && c.req.method === "POST") {
    const email = await typedEmail(copy.clone());
    const until = email ? await passwordWaitUntil(db, email) : null;
    if (until) {
      return c.json(
        {
          code: "TOO_MANY_WRONG_PASSWORDS",
          message: "Too many wrong passwords for this address. Try again later.",
          retryAt: new Date(until).toISOString(),
        },
        429,
      );
    }
  }
  if (path === "/api/auth/request-password-reset" && c.req.method === "POST") {
    const email = await typedEmail(c.req.raw.clone());
    if (email && !(await resetEmailAllowed(db, email))) return c.json(RESET_ANSWER);
  }
  // Choosing a new password from the emailed link: that email shows its link was used (U26).
  const reset =
    path === "/api/auth/reset-password" && c.req.method === "POST" ? c.req.raw.clone() : null;
  const response = await auth.handler(c.req.raw);
  if (reset && response.ok) {
    await inBackground(c, markResetLinkUsed(c.env, reset));
  }
  // A wrong password (U15): kept against the account whose address was typed, after the answer
  // is sent and without touching it, so it tells nobody whether the address has an account.
  if (attempt && response.status === 401) {
    await inBackground(c, recordFailedSignInFrom(c.env, attempt, response.clone()));
  }
  if (settle && (response.ok || response.status === 401)) {
    await inBackground(c, settleSignInAttempt(db, settle, response.clone()));
  }
  if (signUpOrIn) return withSignUpProof(c.env, url, copy, response);
  // An admin acting as someone never shows in that person's own list of sessions.
  if (path === "/api/auth/list-sessions" && response.ok) {
    const sessions = (await response.json()) as { impersonatedBy?: string | null }[];
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    return new Response(JSON.stringify(sessions.filter((s) => !s.impersonatedBy)), {
      status: response.status,
      headers,
    });
  }
  return response;
});

// Which sign-in buttons the app should show on this deployment, and whether creating an account
// needs an invite code right now.
app.get("/api/sign-in-methods", async (c) =>
  c.json({
    ...signInMethods(c.env),
    signUpCodeRequired: await readSetting(database(c.env.DB), "sign_up_requires_code"),
  }),
);

// Invite and promo codes: at sign-up and from the Account page.
app.route("/", codeRoutes);

// "Check your email": whether the sign-up link arrived, and fixing a mistyped address (U14).
app.route("/", signUpRoutes);

// What happened to the emails Fennl sent, from Resend's webhook (U14). No session: signed.
app.route("/", emailRoutes);

// The browsers each household uses, and the device limit (phase B6).
app.route("/", deviceRoutes);

// Something the app stopped for a limit, kept for the admin console once checked (U15).
app.route("/", limitRoutes);

// What Fennl couldn't read in a recipe saved or imported, kept without who sent it (U28).
app.route("/", readingGapRoutes);
// Files Fennl can't read, sent by the person so its team can add their kind (U55).
app.route("/", sharedFileRoutes);
app.route("/", familyRoutes);

// Sending and fetching recipe changes (phase C3).
app.route("/", syncRoutes);
app.route("/", trashRoutes);
app.route("/", exportRoutes);

// Uploading and showing photos (phase D1).
app.route("/", imageRoutes);

// Reading recipes from web pages into drafts for review (phase E4).
app.route("/", importRoutes);

// The household's AI imports this month, for the Account page (phase E7).
app.route("/", aiRoutes);

// The Chrome extension's connection to an account (phase E5).
app.route("/", extensionLinkRoutes);
app.route("/", extensionRoutes);

// A person's saved searches for the recipe list (phase C13b).
app.route("/", savedSearchRoutes);
app.route("/", sharperPhotoRoutes);
app.route("/", sharperPhotoExtensionRoutes);

// Drafts: what a person changed in the recipe editor before Done (U27 part 3).
app.route("/", draftRoutes);

// "Not a duplicate" answers for the duplicate finder (phase C14).
app.route("/", duplicateRoutes);
app.route("/", versionRoutes);
app.route("/", arrangeRoutes);

// Timers that alert the phone with the screen locked (U10).
app.route("/", pushRoutes);

// The caller's household, for the Account page.
app.get("/api/household", requireHousehold, async (c) => {
  const { db, userId, household } = c.var.signedIn;
  return c.json(await householdSummary(db, household, userId));
});

// What the caller's household may do: its plan and limits (computed here, never by the app).
app.get("/api/entitlements", requireHousehold, async (c) => {
  const { db, household } = c.var.signedIn;
  return c.json(await householdEntitlements(db, household.householdId));
});

// Choosing a new password, required after a temporary one from support (phase B7). Not behind
// requireHousehold, which refuses until this is done.
app.post("/api/account/password", async (c) => {
  const auth = await createAuth(c.env, c.req.raw);
  const result = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!result) return c.json({ error: "unauthorized" }, 401);
  if (result.session.impersonatedBy) return c.json({ error: "not_while_impersonating" }, 403);
  const body = (await c.req.json().catch(() => null)) as {
    currentPassword?: unknown;
    newPassword?: unknown;
  } | null;
  const currentPassword = body?.currentPassword;
  const newPassword = body?.newPassword;
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return c.json({ error: "invalid" }, 400);
  }
  if (currentPassword === newPassword) return c.json({ error: "SAME_PASSWORD" }, 400);
  try {
    await auth.api.changePassword({
      body: { currentPassword, newPassword, revokeOtherSessions: false },
      headers: c.req.raw.headers,
    });
  } catch (error) {
    const code = (error as { body?: { code?: string } }).body?.code ?? "FAILED";
    return c.json({ error: code }, 400);
  }
  await database(c.env.DB)
    .update(user)
    .set({ mustChangePassword: false })
    .where(eq(user.id, result.user.id));
  return c.json({ ok: true });
});

// Sending feedback from the app (phase B8).
app.route("/", feedbackRoutes);

// Changing the account's email address (phase B7a).
app.route("/", accountRoutes);

// Deleting the account (H2 part 2): waits 7 days; signing in cancels it.
app.route("/", deletionRoutes);

// The account's color scheme, which follows the person to every device.
app.put("/api/account/appearance", requireHousehold, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  const colorScheme = (body as { colorScheme?: unknown } | null)?.colorScheme;
  if (!isColorScheme(colorScheme)) return c.json({ error: "invalid_color_scheme" }, 400);
  const { db, userId } = c.var.signedIn;
  await db.update(user).set({ colorScheme }).where(eq(user.id, userId));
  return c.json({ colorScheme });
});

// The account's choice of units for reading recipes (phase F1): as written, US or metric.
app.put("/api/account/units", requireHousehold, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  const units = (body as { units?: unknown } | null)?.units;
  if (!isUnitSystem(units)) return c.json({ error: "invalid_units" }, 400);
  const { db, userId } = c.var.signedIn;
  await db.update(user).set({ units }).where(eq(user.id, userId));
  return c.json({ units });
});

// How recipes' steps show the ingredients they use (U70): off, under each step, or in the text.
app.put("/api/account/step-ingredients", requireHousehold, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  const choice = (body as { choice?: unknown } | null)?.choice;
  if (!isStepIngredients(choice)) return c.json({ error: "invalid_setting" }, 400);
  const { db, userId } = c.var.signedIn;
  await db.update(user).set({ stepIngredients: choice }).where(eq(user.id, userId));
  return c.json({ choice });
});

// Nutrition shown or hidden everywhere, kept either way (phase F4). Follows the account.
app.put("/api/account/nutrition", requireHousehold, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  const hidden = (body as { hidden?: unknown } | null)?.hidden;
  if (typeof hidden !== "boolean") return c.json({ error: "invalid_setting" }, 400);
  const { db, userId } = c.var.signedIn;
  await db.update(user).set({ hideNutrition: hidden }).where(eq(user.id, userId));
  return c.json({ hidden });
});

// Sharper photos from the web for recipes imported from Paprika (U44): on unless turned off.
// Follows the account; off, nothing more is fetched for the person's recipes.
app.put("/api/account/sharper-photos", requireHousehold, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  const on = (body as { on?: unknown } | null)?.on;
  if (typeof on !== "boolean") return c.json({ error: "invalid_setting" }, 400);
  const { db, userId } = c.var.signedIn;
  await db.update(user).set({ sharperPhotosOff: !on }).where(eq(user.id, userId));
  return c.json({ on });
});

// What Fennl's browser button does with a page that needs an AI import (U55 part 5, owner's
// choices 2026-12-09): ask first, always read it, or never; following the account.
app.put("/api/account/extension-ai", requireHousehold, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  const choice = (body as { choice?: unknown } | null)?.choice;
  if (!isExtensionAi(choice)) return c.json({ error: "invalid_setting" }, 400);
  const { db, userId } = c.var.signedIn;
  await db
    .update(user)
    .set({ extensionAi: choice === "ask" ? null : choice })
    .where(eq(user.id, userId));
  return c.json({ choice });
});

// What printouts hold (phase F6): the layout and switches, following the account to every device.
app.put("/api/account/print", requireHousehold, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  const options = (body as { options?: unknown } | null)?.options;
  if (!isPrintOptions(options)) return c.json({ error: "invalid_print_options" }, 400);
  const { db, userId } = c.var.signedIn;
  await db
    .update(user)
    .set({ printOptions: JSON.stringify(options) })
    .where(eq(user.id, userId));
  return c.json({ options });
});

// The left panel's quick searches and their order (U18), following the account to every device.
app.put("/api/account/quick-searches", requireHousehold, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  const items = (body as { items?: unknown } | null)?.items;
  if (!isQuickSearchList(items)) return c.json({ error: "invalid_quick_searches" }, 400);
  const { db, userId } = c.var.signedIn;
  await db
    .update(user)
    .set({ quickSearches: JSON.stringify(items) })
    .where(eq(user.id, userId));
  return c.json({ items });
});

// How the recipe list starts on a device that hasn't chosen cards or list yet (U43): one for
// larger screens, one for phone-sized ones, following the account to every device.
app.put("/api/account/list-views", requireHousehold, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  const views = (body as { views?: unknown } | null)?.views;
  if (!isListViewDefaults(views)) return c.json({ error: "invalid_list_views" }, 400);
  const { db, userId } = c.var.signedIn;
  await db
    .update(user)
    .set({ listViews: JSON.stringify({ wide: views.wide, narrow: views.narrow }) })
    .where(eq(user.id, userId));
  return c.json({ views });
});

// The recipe list's columns on a larger screen (U43 part 2): which, in what order, and the
// categories under the title, following the account to every computer.
app.put("/api/account/list-columns", requireHousehold, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  const value = (body as { columns?: unknown } | null)?.columns;
  if (!isListColumns(value)) return c.json({ error: "invalid_list_columns" }, 400);
  const columns = { columns: value.columns, categories: value.categories };
  const { db, userId } = c.var.signedIn;
  await db
    .update(user)
    .set({ listColumns: JSON.stringify(columns) })
    .where(eq(user.id, userId));
  return c.json({ columns });
});

// The admin console's own data. Every route here goes through requireAdmin.
app.get("/api/admin/me", requireAdmin, async (c) => {
  const admin = c.var.admin;
  const passkeys = await admin.db
    .select({ id: passkey.id, name: passkey.name, createdAt: passkey.createdAt })
    .from(passkey)
    .where(eq(passkey.userId, admin.userId))
    .all();
  return c.json({
    name: admin.name,
    email: admin.email,
    signedInAt: admin.signedInAt.toISOString(),
    expiresAt: admin.expiresAt.toISOString(),
    passkeys,
  });
});

// The activity log, newest first; ?account=<user id> shows only actions by or about that account.
app.get("/api/admin/audit", requireAdmin, async (c) => {
  const rows = await recentAdminActions(c.env, 100, c.req.query("account") || undefined);
  const names = await accountNames(
    c.var.admin.db,
    [...new Set(rows.flatMap((r) => [r.adminUserId, r.targetUserId ?? ""]))].filter(Boolean),
  );
  return c.json(
    rows.map((row) => ({
      ...row,
      adminEmail: names.get(row.adminUserId) ?? null,
      targetEmail: row.targetUserId ? (names.get(row.targetUserId) ?? null) : null,
      details: row.details ? (JSON.parse(row.details) as unknown) : null,
    })),
  );
});

// Codes and the invite-only switch (phase B5).
app.route("/api/admin", adminCodeRoutes);
// People who asked for an invite on the front page (U57).
app.route("/api/admin", adminInviteRequestRoutes);

// Account lookup, password help, overrides and tier limits (phase B7).
app.route("/api/admin", adminAccountRoutes);
// Needs attention, and the account page's findings, history and new tools (U15).
app.route("/api/admin", adminAttentionRoutes);
// Suspend, Lift suspension, Delete on request, and an account's photos with Remove photo (H2).
app.route("/api/admin", adminSafetyRoutes);
app.route("/api/admin", adminBackupRoutes);
app.route("/api/admin", adminProblemRoutes);
app.route("/api/admin", adminUsageRoutes);
app.route("/", usageRoutes);
app.route("/", problemRoutes);
// The AI imports section: cost this month and its settings (phase E7).
app.route("/api/admin", adminAiRoutes);
// Records › What Fennl can't read (U28).
app.route("/api/admin", adminReadingGapRoutes);
// Records › Shared files (U55).
app.route("/api/admin", adminSharedFileRoutes);

// The feedback inbox (phase B8).
app.route("/api/admin", adminFeedbackRoutes);

app.all("/api/admin/*", (c) => c.json({ error: "not_found" }, 404));

// Local development and tests only: emails that would have been sent.
app.get("/api/dev/outbox", (c) => {
  if (c.env.DEV_EMAIL_OUTBOX !== "true" || c.env.RESEND_API_KEY) {
    return c.json({ error: "not_found" }, 404);
  }
  return c.json(
    devOutbox.list(c.req.query("to")).map(({ id, kind, userId, to, subject, text, sentAt }) => ({
      id,
      kind,
      userId,
      to,
      subject,
      text,
      sentAt,
    })),
  );
});

// Local browser tests only: setting up codes, limits and switches (worker/dev/testSetup.ts).
app.route("/", testSetupRoutes);

// The admin console's page. The API above does the real checks; this keeps the page itself
// behind Access too.
app.get("/admin", serveAdmin);
app.get("/admin/*", serveAdmin);

async function serveAdmin(c: Context<{ Bindings: Env }>) {
  if (!(await passedAccess(c.req.raw, c.env, accessContext(c)))) {
    return c.text("The admin area is closed.", 403);
  }
  return c.env.ASSETS.fetch(new Request(new URL("/admin", c.req.url)));
}

// Everything else: unknown API routes get JSON; pages and files come from the built app.
app.notFound((c) => {
  if (new URL(c.req.url).pathname.startsWith("/api/")) return c.json({ error: "not_found" }, 404);
  return c.env.ASSETS.fetch(c.req.raw);
});

/**
 * Scheduled work (wrangler.jsonc "triggers"). Every hour: remove accounts whose email was never
 * verified (worker/account/purge.ts), delete for good recipes in Trash for more than 30 days
 * (worker/sync/trash.ts), remove import drafts nobody reviewed (worker/import/jobs.ts), timer
 * alerts a day after they ended (worker/push/timerAlerts.ts), records of emails sent more
 * than 90 days ago (worker/email/delivery.ts), account events over 90 days old
 * (worker/account/events.ts, U15) and the record of what Fennl can't read after a year
 * (worker/readingGaps/record.ts, U28).
 */
async function scheduled(controller: ScheduledController, env: Env) {
  const db = database(env.DB);
  // Each task on its own: one that fails is logged and the rest still run (2026-11-30: before,
  // a failure early on stopped everything after it, the photo grace check included).
  let failed = 0;
  const step = async (name: string, task: () => Promise<void>) => {
    try {
      await task();
    } catch (error) {
      failed += 1;
      console.error(`Hourly job: ${name} failed`, error);
      await recordProblem(db, {
        source: "housekeeping",
        title: `Hourly job: ${name} failed`,
        place: name,
        release: RELEASE,
        detail: error instanceof Error ? (error.stack ?? error.message) : String(error),
      });
    }
  };

  await step("unverified accounts", async () => {
    const removed = await removeUnverifiedAccounts(db);
    if (removed.length > 0) {
      // Kept in the Worker's logs (no admin did this, so it isn't in the admin audit log).
      console.log(`Removed ${removed.length} account(s) never verified: ${removed.join(", ")}`);
    }
  });
  // Accounts whose 7 days after "Delete account" are over (H2 part 2).
  await step("deleted accounts", async () => {
    const deleted = await deleteDueAccounts(env, db);
    if (deleted > 0) console.log(`Deleted ${deleted} account(s) at their owner's request`);
  });
  await step("Trash", async () => {
    const expunged = await expungeOldTrash(db);
    if (expunged > 0) console.log(`Deleted ${expunged} recipe(s) from Trash for good`);
  });
  await step("import drafts", async () => {
    const drafts = await removeOldImportJobs(db);
    if (drafts > 0) console.log(`Removed ${drafts} import draft(s) never reviewed`);
  });
  await step("AI outcomes", async () => {
    const outcomes = await removeOldOutcomes(db);
    if (outcomes > 0) console.log(`Removed ${outcomes} AI import outcome(s) over two years old`);
  });
  await step("timer alerts", async () => {
    const alerts = await removeOldTimerAlerts(db);
    if (alerts > 0) console.log(`Removed ${alerts} finished timer alert(s)`);
  });
  await step("email records", async () => {
    const emails = await removeOldEmailMessages(db);
    if (emails > 0) console.log(`Removed the records of ${emails} email(s) over 90 days old`);
  });
  await step("unconfirmed invite requests", async () => {
    const unconfirmed = await removeUnconfirmedInviteRequests(db);
    if (unconfirmed > 0)
      console.log(`Removed ${unconfirmed} invite request(s) whose address was never confirmed`);
  });
  await step("account events", async () => {
    const events = await removeOldAccountEvents(db);
    if (events > 0) console.log(`Removed ${events} account event(s) over 90 days old`);
  });
  await step("reading gaps", async () => {
    const gaps = await removeOldReadingGaps(db);
    if (gaps > 0)
      console.log(`Removed ${gaps} record(s) of what Fennl can't read, over a year old`);
  });
  await step("import photos", async () => {
    const importPhotos = await removeImportPhotos(db, env.IMAGES);
    if (importPhotos > 0) console.log(`Removed ${importPhotos} photo(s) kept for finished imports`);
  });
  await step("sharper photos held", async () => {
    const held = await removeHeldSharperPhotos(db, env.IMAGES);
    if (held > 0)
      console.log(`Removed ${held} sharper photo(s) the extension handed over, no longer needed`);
  });

  // Photo housekeeping (phase D3): photos nothing shows, the 90-day grace period, then the R2
  // objects of every photo removed, and once a day a check of the rows against R2.
  await step("unused photos", async () => {
    const unused = await markUnusedImages(db);
    if (unused > 0) console.log(`Removed ${unused} photo(s) nothing has shown for a week`);
  });
  await step("photo grace periods", async () => {
    const grace = await photoGracePeriods(
      db,
      createEmailSender(env),
      Date.now(),
      env.APP_HOSTNAME ? `https://${env.APP_HOSTNAME}` : null,
    );
    if (Object.values(grace).some((n) => n > 0)) console.log("Photo grace periods", grace);
  });
  await step("removed photos' stored copies", async () => {
    const purged = await purgeDeletedImages(db, env.IMAGES);
    if (purged > 0) console.log(`Deleted the stored copies of ${purged} removed photo(s)`);
  });
  if (isReconcileRun(controller.scheduledTime)) {
    await step("photo storage check", async () => {
      const report = await reconcileImages(db, env.IMAGES);
      const { missing, ...rest } = report;
      if (missing.length > 0) console.error(`Photos missing from storage: ${missing.join(", ")}`);
      console.log("Photo storage check", {
        ...rest,
        removed: rest.removed.length,
        unknown: rest.unknown.length,
      });
    });
  }
  // Backups (H3): tonight's copies, carried on each hour until every account is done, and once a
  // month a check that the copies read back.
  await step("backups", async () => {
    const night = await backupsHour(db, env, controller.scheduledTime);
    if (night.copied > 0 || night.failed > 0) console.log("Backups tonight", night);
  });
  if (isBackupCheckRun(controller.scheduledTime)) {
    await step("backup check", async () => {
      const problems = await checkBackups(db, env, controller.scheduledTime);
      if (problems.length > 0) throw new Error(`Backup check: ${problems.join("; ")}`);
    });
  }
  // Problems (H4): the services' limits, counts past keeping, and the emails waiting.
  await step("service limits", async () => {
    await checkServiceLimits(db, controller.scheduledTime);
  });
  // The database's size, its parts and the largest accounts, once a day (2026-12-18).
  await step("database size", async () => {
    await saveDatabaseDay(db, controller.scheduledTime);
  });
  // The AI company's models, once a week (U68): a newer one out, or one Fennl uses retiring.
  await step("AI models", async () => {
    await checkAiModels(db, env, controller.scheduledTime);
  });
  // Usage (H4): yesterday's totals, once the day is over.
  await step("usage", async () => {
    await saveUsageDay(db, controller.scheduledTime);
  });
  await step("problems", async () => {
    await removeOldProblems(db);
    await sendDueProblemEmails(db, env);
  });
  // Still a failed run in the Worker's records when anything failed.
  if (failed > 0) throw new Error(`Hourly job: ${failed} task(s) failed`);
}

export default {
  fetch: app.fetch,
  scheduled,
  // The TIMER_ALERTS queue (U10): a timer's alert, delivered when it ends.
  queue: async (batch, env) => {
    try {
      await deliverTimerAlerts(batch, env);
    } catch (error) {
      await recordProblem(database(env.DB), {
        source: "server",
        title:
          error instanceof Error
            ? kindOf(`${error.name}: ${error.message}`)
            : "Timer alerts failed",
        place: "Timer alerts (queue)",
        release: RELEASE,
        detail: error instanceof Error ? (error.stack ?? error.message) : null,
      });
      throw error;
    }
  },
} satisfies ExportedHandler<Env, TimerAlertMessage>;
