/**
 * Everything the Worker receives from Cloudflare: bindings from wrangler.jsonc, plus secrets.
 * Written by hand (`wrangler types` only generates the runtime types) so that optional settings
 * stay optional. Keep it in step with wrangler.jsonc.
 *
 * Secrets are set by CI from GitHub secrets (docs/setup/b2-email-and-sign-in.md), or come from
 * .dev.vars in local development.
 */
interface FennlEnv {
  /** D1 database: "fennl" in production, "fennl-preview" for previews (wrangler.jsonc). */
  DB: D1Database;
  /** The built app and admin console (wrangler.jsonc "assets"). */
  ASSETS: Fetcher;
  /** R2 bucket with the write-once copy of admin_audit_log (wrangler.jsonc). */
  AUDIT_LOG: R2Bucket;
  /** R2 bucket with recipe photos, named "<owner>/<hash>" (wrangler.jsonc, worker/images). */
  IMAGES: R2Bucket;
  /** R2 bucket with each person's nightly copy, "<user>/<time>.ndjson.gz" (H3, worker/backups). */
  BACKUPS: R2Bucket;
  /**
   * The app's own address in production (from the GitHub variable APP_HOSTNAME, set at build
   * time). Links in emails the admin console sends point here. Unset in previews and locally,
   * where the app and admin console share one address.
   */
  APP_HOSTNAME?: string;
  /**
   * The admin console's own address in production (from the GitHub variable ADMIN_HOSTNAME,
   * set at build time). Unset in previews and local development, where /admin is used.
   */
  ADMIN_HOSTNAME?: string;
  /**
   * The front page's own address in production (U57, from the GitHub variable SITE_HOSTNAME, set
   * at build time), for example "fennl.app"; "www." before it redirects there. Unset in previews
   * and local development, where the front page is under /site. Without the variable a production
   * build is given an address that can't exist, so the front page is off.
   */
  SITE_HOSTNAME?: string;
  /**
   * "true" once Fennl is live (U57, from the GitHub variable SITE_PUBLIC): the front page answers
   * everyone. Anything else keeps it to people Cloudflare Access let in, and tells search engines
   * not to list it.
   */
  SITE_PUBLIC?: string;
  /** The front page's own Access application's audience tag(s), comma-separated (U57). */
  SITE_ACCESS_AUD?: string;
  /**
   * Cloudflare Turnstile on Join the beta (U57, docs/setup/u57-front-page.md): the widget's
   * site key (public, from the GitHub variable TURNSTILE_SITE_KEY, set at build time) and its
   * secret key (from the GitHub secret TURNSTILE_SECRET_KEY). Without them there's no check.
   */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Cloudflare Access team domain, for example "fennl.cloudflareaccess.com". */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's audience tag(s), comma-separated. */
  ACCESS_AUD?: string;
  /** Where admin sign-in and passkey alerts are emailed. */
  ADMIN_ALERT_EMAIL?: string;
  /** "true" only in local development: treat requests to localhost as passing Access. */
  ACCESS_DEV_BYPASS?: string;
  /** Signs sign-in sessions. CI creates it once per Worker; Cloudflare keeps it. */
  BETTER_AUTH_SECRET: string;
  /** Resend API key. Without it, email can't be sent (except to the local dev outbox). */
  RESEND_API_KEY?: string;
  /** Sender for account emails, for example `Fennl <hello@mail.example.com>`. */
  EMAIL_FROM?: string;
  /**
   * Where replies to emails sent to people go, for example `support@example.com` (GitHub variable
   * EMAIL_REPLY_TO). CI writes "none" when it's unset, and anything but an address is ignored.
   */
  EMAIL_REPLY_TO?: string;
  /**
   * "cloudflare" sends through Cloudflare's Email Sending (`EMAIL` below) from
   * CLOUDFLARE_EMAIL_FROM instead of Resend. Anything else, or unset, means Resend. For now only
   * the preview Worker gets it (GitHub variable PREVIEW_EMAIL_SERVICE), to compare the two
   * (docs/setup/cloudflare-email-test.md).
   */
  EMAIL_SERVICE?: string;
  /**
   * Sender for Cloudflare's Email Sending, on its own test address, for example
   * `Fennl <accounts@test-mail.example.com>` (GitHub variable PREVIEW_CLOUDFLARE_EMAIL_FROM).
   */
  CLOUDFLARE_EMAIL_FROM?: string;
  /** Cloudflare's Email Sending (wrangler.jsonc "send_email"): only the preview Worker has it. */
  EMAIL?: SendEmail;
  /**
   * The signing secret of Resend's webhook (`whsec_...`, phase U14): checks that calls to
   * POST /api/email/events come from Resend. Without it the route answers 404. Production only:
   * previews get no events.
   */
  RESEND_WEBHOOK_SECRET?: string;
  /**
   * A second Resend API key, with Full access (phase U14), used ONLY by
   * worker/email/suppressions.ts to take an address off Resend's suppression list. Never used to
   * send, never logged. Production only, so a preview can't unblock real addresses.
   */
  RESEND_MANAGE_KEY?: string;
  /** "Continue with Google" appears only when both are set. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** "Continue with Apple" appears only when all four are set. CLIENT_ID is the Services ID. */
  APPLE_CLIENT_ID?: string;
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  /** The .p8 key file's contents (PEM, "-----BEGIN PRIVATE KEY-----"). */
  APPLE_PRIVATE_KEY?: string;
  /**
   * Anthropic API key, for reading recipes with Claude (phase E7, docs/setup/e7-ai-import.md).
   * Without it, AI import is unavailable.
   */
  ANTHROPIC_API_KEY?: string;
  /**
   * Timer alerts waiting for their timer to end (U10, wrangler.jsonc "queues";
   * worker/push/timerAlerts.ts).
   */
  TIMER_ALERTS: Queue<import("./push/timerAlerts").TimerAlertMessage>;
  /**
   * Fennl's key for sending push notifications (timer alerts, U10): a P-256 private key as JWK.
   * CI makes it once for production and keeps it, like BETTER_AUTH_SECRET. Without it, alerts
   * with the phone locked are unavailable.
   */
  PUSH_PRIVATE_KEY?: string;
  /** "fake" only in tests and local development: a stand-in AI with no vendor (worker/ai/fake.ts). */
  AI_PROVIDER?: string;
  /** "true" only in local development and tests: keep emails in memory instead of sending them. */
  DEV_EMAIL_OUTBOX?: string;
  /**
   * "off" only in local development and the browser tests: sharper photos for Paprika imports
   * (U44, worker/sharperPhotos/) never reach real websites: every site is taken to refuse
   * Fennl's server, so each photo is left for the Chrome extension.
   */
  SHARPER_PHOTOS_FETCH?: string;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- names the interface above
interface Env extends FennlEnv {}

declare namespace Cloudflare {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- used by cloudflare:test
  interface Env extends FennlEnv {}
}

/** Which build this is (vite.config.ts "define"): the commit's short ID. Not set in tests. */
declare const __APP_VERSION__: string | undefined;
