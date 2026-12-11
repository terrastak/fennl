import type { EmailKind } from "../../shared/emailDelivery";
import { database } from "../db/client";
import { cloudflareSender } from "./cloudflare";
import { recordSentEmail } from "./delivery";
import { devOutbox } from "./outbox";
import { resendSender } from "./resend";

/** One email's content, always with both a plain-text and an HTML version (./templates.ts). */
export interface EmailContent {
  to: string;
  subject: string;
  text: string;
  html: string;
  /**
   * The copy Fennl keeps (U26), when it differs from `html`: a link that works like a key to the
   * account replaced by a note. Left out, `html` is kept as it is.
   */
  copyHtml?: string;
}

/** One email to send: its content, which kind it is and whose account it's about. */
export interface EmailMessage extends EmailContent {
  kind: EmailKind;
  /** The account it's sent for; null for notices to Fennl's owner (not recorded). */
  userId: string | null;
  /**
   * What identifies the email's link when it's used (U26): the token in a verify or reset link,
   * or a photo email's ref. Only its SHA-256 is kept (./links.ts).
   */
  linkRef?: string | undefined;
  /**
   * Where replies go (`support@`, GitHub variable EMAIL_REPLY_TO), set by `createEmailSender`
   * on every email to a person; never on notices to Fennl's owner.
   */
  replyTo?: string | undefined;
}

/** What the email service answered: its id for the email, when it gives one. */
export interface SentEmail {
  id: string | null;
}

/**
 * The one way Fennl sends email. Everything goes through this function, so changing email
 * services means writing one new adapter (like ./resend.ts) and choosing it here.
 */
export type SendEmail = (message: EmailMessage) => Promise<SentEmail>;

export class EmailNotConfiguredError extends Error {
  constructor() {
    super("Email sending is not configured: set RESEND_API_KEY and EMAIL_FROM.");
    this.name = "EmailNotConfiguredError";
  }
}

function adapter(env: Env): SendEmail {
  // Cloudflare's Email Sending, only where it's chosen and set up: for now the preview Worker,
  // to compare it with Resend from a test address (docs/setup/cloudflare-email-test.md).
  if (env.EMAIL_SERVICE === "cloudflare" && env.EMAIL && env.CLOUDFLARE_EMAIL_FROM) {
    return cloudflareSender({ binding: env.EMAIL, from: env.CLOUDFLARE_EMAIL_FROM });
  }
  if (env.RESEND_API_KEY && env.EMAIL_FROM) {
    return resendSender({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM });
  }
  if (env.DEV_EMAIL_OUTBOX === "true") return devOutbox.send;
  return async () => {
    throw new EmailNotConfiguredError();
  };
}

/**
 * The address replies to Fennl's emails go to (owner's choice 2026-12-11: `support@`, forwarded
 * to the owner, docs/setup/support-email.md). CI always writes EMAIL_REPLY_TO, "none" when the
 * GitHub variable is unset, so anything that isn't an address means replies go to the sender.
 */
export function replyAddress(env: Env): string | undefined {
  const value = env.EMAIL_REPLY_TO?.trim();
  return value && /^[^\s@<>]+@[^\s@<>]+$/.test(value) ? value : undefined;
}

/**
 * Picks the email service, and records every email sent for an account (phase U14,
 * ./delivery.ts), including one the service refused outright, which is then rethrown.
 */
export function createEmailSender(env: Env): SendEmail {
  const send = adapter(env);
  const replyTo = replyAddress(env);
  const record = async (message: EmailMessage, outcome: { id: string | null } | Error) => {
    if (!message.userId || !env.DB) return;
    try {
      await recordSentEmail(database(env.DB), message, outcome);
    } catch (error) {
      console.error("Couldn't record a sent email", error);
    }
  };
  return async (original) => {
    const message =
      replyTo && original.kind !== "owner_notice" ? { ...original, replyTo } : original;
    let sent: SentEmail;
    try {
      sent = await send(message);
    } catch (error) {
      await record(message, error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
    await record(message, sent);
    return sent;
  };
}
