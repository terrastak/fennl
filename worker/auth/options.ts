import type { BetterAuthOptions } from "better-auth";
import { eq } from "drizzle-orm";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { passkey } from "@better-auth/passkey";
import { admin, organization } from "better-auth/plugins";
import { adminAccessControl, adminRoles } from "../admin/roles";
import { checkSignUp, grantSignUpCode } from "../codes/signUp";
import type { Database } from "../db/client";
import * as schema from "../db/schema";
import type { SendEmail } from "../email/email";
import { markLinkUsed } from "../email/links";
import { PASSWORD_LENGTH } from "../../shared/password";
import { passwordResetEmail, verificationEmail } from "../email/templates";
import { activeHouseholdFor } from "../household/household";
import { signInMethodFor, type SignInMethod } from "./signInMethod";

/** A new session, as the admin area's alerts and audit log see it (worker/admin/events.ts). */
export interface SessionCreatedEvent {
  userId: string;
  sessionId: string;
  method: SignInMethod;
  request: Request | undefined;
  /** The admin acting as the person (phase C12), for a session that is them. */
  impersonatedBy: string | null;
}

export interface AuthSettings {
  /** This deployment's own origin, taken from the incoming request (never hardcoded). */
  origin: string;
  secret: string;
  db: Database;
  sendEmail: SendEmail;
  google?: { clientId: string; clientSecret: string } | undefined;
  apple?: { clientId: string; clientSecret: string } | undefined;
  /** Runs after every new session (admin sign-in alerts and audit log). */
  onSessionCreated?: ((event: SessionCreatedEvent) => Promise<void>) | undefined;
  /** Runs after a passkey is registered. */
  onPasskeyRegistered?:
    ((userId: string, request: Request | undefined) => Promise<void>) | undefined;
}

export const AUTH_BASE_PATH = "/api/auth";

/**
 * Which addresses a passkey works on. A passkey is tied to this "relying party ID". Every preview
 * link is its own address (pr-15-fennl-preview.<account>.workers.dev), so on workers.dev it's the
 * account's subdomain (<account>.workers.dev), and an admin's passkey works on every preview.
 * Elsewhere (the admin address, localhost) it's the exact address.
 */
export function passkeyRpId(hostname: string): string {
  const labels = hostname.split(".");
  return hostname.endsWith(".workers.dev") && labels.length > 3
    ? labels.slice(-3).join(".")
    : hostname;
}
export const MIN_PASSWORD_LENGTH = PASSWORD_LENGTH.min;

/**
 * Better Auth settings for Fennl. Kept free of Cloudflare specifics so the schema generator
 * (worker/auth/cli.ts) can load it too.
 */
export function authOptions(settings: AuthSettings) {
  const origin = new URL(settings.origin);
  const socialProviders: NonNullable<BetterAuthOptions["socialProviders"]> = {};
  if (settings.google) socialProviders.google = { ...settings.google, prompt: "select_account" };
  if (settings.apple) socialProviders.apple = settings.apple;

  return {
    appName: "Fennl",
    baseURL: settings.origin,
    basePath: AUTH_BASE_PATH,
    secret: settings.secret,
    database: drizzleAdapter(settings.db, { provider: "sqlite", schema }),
    telemetry: { enabled: false },
    // Apple posts its answer back from its own site (response_mode=form_post).
    trustedOrigins: ["https://appleid.apple.com"],
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: PASSWORD_LENGTH.max,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      // A new password from the reset email replaces a temporary one from support (phase B7).
      onPasswordReset: async ({ user: person }) => {
        await settings.db
          .update(schema.user)
          .set({ mustChangePassword: false })
          .where(eq(schema.user.id, person.id));
      },
      sendResetPassword: async ({ user, url, token }) => {
        await settings.sendEmail({
          ...passwordResetEmail(user, url),
          kind: "password_reset",
          userId: user.id,
          // The email's record shows when its link chose a password (U26, worker/index.ts).
          linkRef: token,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // Signing in before verifying sends a fresh link.
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({ user, url, token }) => {
        await settings.sendEmail({
          ...verificationEmail(user, url),
          kind: "verification",
          userId: user.id,
          linkRef: token,
        });
      },
      // The email whose link verified the address shows it was used (U26).
      afterEmailVerification: async (_user, request) => {
        const token = request ? new URL(request.url).searchParams.get("token") : null;
        if (token) await markLinkUsed(settings.db, token);
      },
    },
    socialProviders,
    user: {
      additionalFields: {
        // The color scheme follows the account to every device (CLAUDE.md, "Design"). Only
        // PUT /api/account/appearance changes it, after checking the value; Better Auth's own
        // update-user endpoint can't (input: false).
        colorScheme: { type: "string", required: false, input: false },
        // US, metric or as written (phase F1): follows the account like the color scheme. Only
        // PUT /api/account/units changes it.
        units: { type: "string", required: false, input: false },
        // How steps show the ingredients they use (U70). Only PUT /api/account/step-ingredients
        // changes it.
        stepIngredients: { type: "string", required: false, input: false },
        // Nutrition hidden everywhere without deleting it (phase F4). Only
        // PUT /api/account/nutrition changes it.
        hideNutrition: { type: "boolean", required: false, input: false },
        // Sharper photos from the web for imported recipes turned off (U44); on unless set. Only
        // PUT /api/account/sharper-photos changes it.
        sharperPhotosOff: { type: "boolean", required: false, input: false },
        // What printouts hold (phase F6), as JSON (shared/print.ts). Only PUT /api/account/print
        // changes it.
        printOptions: { type: "string", required: false, input: false },
        // The left panel's quick searches and their order (U18), as JSON
        // (shared/quickSearches.ts); null until first changed, meaning the starting list. Only
        // PUT /api/account/quick-searches changes it.
        quickSearches: { type: "string", required: false, input: false },
        // How the recipe list starts on a device that hasn't chosen (U43), as JSON
        // (shared/listView.ts); null until first changed. Only PUT /api/account/list-views
        // changes it.
        listViews: { type: "string", required: false, input: false },
        // The recipe list's columns on a larger screen (U43 part 2), as JSON
        // (shared/listColumns.ts); null until first changed. Only PUT /api/account/list-columns
        // changes it.
        listColumns: { type: "string", required: false, input: false },
        // What Fennl's browser button does with a page that needs an AI import (U55 part 5):
        // null (ask first), "always" or "never". Only PUT /api/account/extension-ai changes it.
        extensionAi: { type: "string", required: false, input: false },
        // Suspended by an admin (H2 part 3): when, what the person is told, and whether they may
        // still download their recipes. Only the admin console's tool changes them.
        suspendedAt: { type: "date", required: false, input: false },
        unsuspendedAt: { type: "date", required: false, input: false },
        suspensionMessage: { type: "string", required: false, input: false },
        suspensionBlocksExport: { type: "boolean", required: false, input: false },
        // Set when an admin gives a temporary password (phase B7): the app asks for a new one
        // before anything else, and household routes refuse until it's changed.
        mustChangePassword: {
          type: "boolean",
          required: false,
          input: false,
          defaultValue: false,
        },
        // When the current email address was verified (phase B7a). Set by the hooks below for
        // every way an address gets verified, and by Fennl's own email change
        // (worker/account/emailChange.ts). Null on older accounts: "date not recorded".
        emailVerifiedAt: { type: "date", required: false, input: false },
        // Why the current address isn't getting Fennl's emails (phase U14, shared/emailDelivery.ts
        // EmailProblem): "bounced", "complained" or "suppressed", else null. Set by the email
        // service's events (worker/email/events.ts); cleared when the address changes, when an
        // email to it is delivered, or by "This address is right".
        emailProblem: { type: "string", required: false, input: false },
      },
      // Better Auth's own email change is off (the default): Fennl runs its own, which keeps
      // every change so support can restore an earlier address (worker/account/emailChange.ts).
    },
    plugins: [
      // Households are Better Auth organizations (CLAUDE.md, "Entitlements model"). Their HTTP
      // endpoints are closed in worker/index.ts until sharing arrives (phase G1); B3 only needs
      // each person's own household, which Fennl manages itself (worker/household/).
      organization({ allowUserToCreateOrganization: false, membershipLimit: 2 }),
      // The admin role (user.role). Its HTTP endpoints are closed in worker/index.ts, and its
      // permissions leave out "set-role" (worker/admin/roles.ts).
      admin({
        ac: adminAccessControl,
        roles: adminRoles,
        defaultRole: "user",
        adminRoles: ["admin"],
        impersonationSessionDuration: 30 * 60,
      }),
      // Passkeys, used only in the admin area for now (worker/admin/).
      passkey({
        rpID: passkeyRpId(origin.hostname),
        rpName: "Fennl",
        origin: origin.origin,
        registration: {
          afterVerification: async ({ user, ctx }) => {
            await settings.onPasskeyRegistered?.(user.id, ctx.request);
          },
        },
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          // Every new account, however it's made (email, Google, Apple), passes the invite and
          // promo code check (worker/codes/signUp.ts).
          before: async (newUser, ctx) => {
            await checkSignUp(settings.db, ctx);
            // Google and Apple hand over addresses they've already verified.
            return newUser.emailVerified
              ? { data: { ...newUser, emailVerifiedAt: new Date() } }
              : undefined;
          },
          after: async (user, ctx) => {
            await grantSignUpCode(settings.db, user.id, ctx);
          },
        },
        update: {
          // The link in a verification email, or Google or Apple joining an unverified account.
          before: async (data) =>
            data.emailVerified === true && !("emailVerifiedAt" in data)
              ? { data: { ...data, emailVerifiedAt: new Date() } }
              : undefined,
        },
      },
      session: {
        create: {
          // Every new session starts in the person's household (created on first sign-in), and
          // records how it was signed in.
          before: async (session, ctx) => ({
            data: {
              ...session,
              activeOrganizationId: await activeHouseholdFor(settings.db, session.userId),
              authMethod: signInMethodFor(ctx?.path),
              lastActiveAt: new Date(),
            },
          }),
          after: async (session, ctx) => {
            await settings.onSessionCreated?.({
              userId: session.userId,
              sessionId: session.id,
              method: signInMethodFor(ctx?.path),
              request: ctx?.request,
              impersonatedBy:
                (session as { impersonatedBy?: string | null }).impersonatedBy ?? null,
            });
          },
        },
      },
    },
    account: {
      // Google and Apple verify the email address, so signing in with them joins an existing
      // account with the same email instead of making a second one.
      accountLinking: { enabled: true, trustedProviders: ["google", "apple"] },
    },
    // Every session check reads the database (no cookie cache), so signing out, resetting a
    // password or removing a device takes effect everywhere at once.
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      additionalFields: {
        // How this session was signed in, and (for admin sessions) when it was last used.
        authMethod: { type: "string", required: false, input: false },
        lastActiveAt: { type: "date", required: false, input: false },
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      // Per IP address. Paths are relative to /api/auth.
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 3 },
        "/request-password-reset": { window: 300, max: 3 },
        "/send-verification-email": { window: 60, max: 2 },
        "/sign-in/social": { window: 60, max: 10 },
        // "Who's signed in?" runs on every page load and only reads; limiting it would add a
        // database write to each one.
        "/get-session": false,
      },
    },
    advanced: {
      // Cloudflare puts the visitor's real address in this header and doesn't let clients set it.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      database: { generateId: () => crypto.randomUUID() },
    },
  } satisfies BetterAuthOptions;
}
