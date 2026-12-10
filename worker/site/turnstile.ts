/**
 * Cloudflare Turnstile (U57, owner's choice 2026-12-10): Join the beta's check that a person, not
 * a script, asked for an invite. The page gets a token from Cloudflare's widget (site/join.ts);
 * the Worker asks Cloudflare whether it's good, with the secret key only the Worker has.
 *
 * Checked against Cloudflare's docs 2026-12-10: developers.cloudflare.com/turnstile/
 * get-started/server-side-validation/ and troubleshooting/testing/. Tokens are at most 2048
 * characters, work once and for 5 minutes. Cloudflare's test secret keys only accept the test
 * widget's dummy token, so they're answered here without asking Cloudflare (tests and local use
 * never reach the internet).
 */

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAX_TOKEN = 2048;

/** What Cloudflare's test widgets hand the page. */
export const TEST_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

/** Cloudflare's test secret keys: the first passes its test token, the others always fail. */
const TEST_SECRETS: Record<string, boolean> = {
  "1x0000000000000000000000000000000AA": true,
  "2x0000000000000000000000000000000AA": false,
  "3x0000000000000000000000000000000AA": false,
};

export type TurnstileOutcome = "passed" | "failed" | "unavailable";

/**
 * Whether the token shows a person. With no secret key set (previews, local development, or
 * before the owner sets it up) there's nothing to check, so it passes. "unavailable" when
 * Cloudflare couldn't be asked: the caller lets the request through, since the confirm email
 * still stands between a script and the list.
 */
export async function checkTurnstile(
  env: Env,
  token: unknown,
  ip: string | undefined,
): Promise<TurnstileOutcome> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return "passed";
  if (typeof token !== "string" || !token || token.length > MAX_TOKEN) return "failed";
  if (secret in TEST_SECRETS) {
    return TEST_SECRETS[secret] && token === TEST_TOKEN ? "passed" : "failed";
  }
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const response = await fetch(SITEVERIFY, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return "unavailable";
    const result = (await response.json()) as { success?: unknown };
    return result.success === true ? "passed" : "failed";
  } catch (error) {
    console.error("Couldn't reach Cloudflare's Turnstile check", error);
    return "unavailable";
  }
}
