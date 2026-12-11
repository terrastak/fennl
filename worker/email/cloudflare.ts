import type { EmailMessage, SendEmail as Sender } from "./email";

/**
 * Sends through Cloudflare's Email Sending with the Worker's `send_email` binding
 * (https://developers.cloudflare.com/email-service/api/send-emails/workers-api/, checked
 * 2026-12-10). For now only the preview Worker has the binding, to try Cloudflare against
 * Resend from a separate test address (docs/setup/cloudflare-email-test.md). Like ./resend.ts,
 * only the email itself goes to Cloudflare, never its kind or whose it is.
 */
export function cloudflareSender(config: { binding: SendEmail; from: string }): Sender {
  const from = parseAddress(config.from);
  return async (message: EmailMessage) => {
    try {
      const sent = await config.binding.send({
        from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      });
      return { id: sent.messageId || null };
    } catch (error) {
      // Cloudflare's errors carry a code such as E_SENDER_DOMAIN_NOT_CONFIGURED; say it plainly.
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Cloudflare refused the email: ${detail.slice(0, 500)}`, { cause: error });
    }
  };
}

/** `Fennl <accounts@example.com>` as Cloudflare's `{ name, email }`; a bare address as it is. */
export function parseAddress(value: string): string | { name: string; email: string } {
  const match = /^\s*(.*?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(value);
  const [, rawName = "", email] = match ?? [];
  if (!email) return value.trim();
  const name = rawName.replace(/^"(.*)"$/, "$1").trim();
  return name ? { name, email } : email;
}
