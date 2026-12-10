/**
 * Ask for an invite without leaving the page (U57). Without this script the form still posts and
 * the Worker answers with the page marked the same way (`data-state` on `[data-ask]`).
 *
 * Cloudflare's check against bots (Turnstile, worker/site/turnstile.ts): when the Worker put a
 * site key on the card (`data-turnstile`), Cloudflare's widget is loaded and run when the form is
 * sent. Most people never see it; when Cloudflare isn't sure, its box takes the form's place
 * (`data-state="human"`) until it's ticked. Checked against Cloudflare's docs 2026-12-10:
 * developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/.
 */
import type { AskResult } from "../shared/inviteRequests";

interface Turnstile {
  render(container: HTMLElement, options: Record<string, unknown>): string | undefined;
  execute(container: HTMLElement): void;
  reset(widget?: string): void;
}

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

const ask = document.querySelector<HTMLElement>("[data-ask]");
const form = ask?.querySelector("form");
const holder = ask?.querySelector<HTMLElement>(".askWidget");

/** Loads Cloudflare's widget and answers a function that gets a token (null if it failed). */
function turnstile(siteKey: string, card: HTMLElement, place: HTMLElement) {
  let widget: string | undefined;
  let waiting: ((token: string | null) => void) | null = null;
  const finish = (token: string | null) => {
    if (card.dataset.state === "human") delete card.dataset.state;
    waiting?.(token);
    waiting = null;
  };
  const loaded = new Promise<Turnstile | null>((resolve) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => {
      const api = window.turnstile ?? null;
      widget = api?.render(place, {
        sitekey: siteKey,
        appearance: "interaction-only",
        execution: "execute",
        callback: (token: string) => finish(token),
        "error-callback": () => finish(null),
        "expired-callback": () => finish(null),
        "before-interactive-callback": () => {
          card.dataset.state = "human";
        },
      });
      resolve(api);
    };
    script.onerror = () => resolve(null);
    document.head.append(script);
  });
  return async (): Promise<string | null> => {
    const api = await loaded;
    if (!api) return null;
    const token = new Promise<string | null>((resolve) => {
      waiting = resolve;
    });
    api.execute(place);
    const result = await token;
    // A token works once: the next try gets a fresh one.
    api.reset(widget);
    return result;
  };
}

if (ask && form) {
  const siteKey = ask.dataset.turnstile;
  const check = siteKey && holder ? turnstile(siteKey, ask, holder) : null;
  let sending = false;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (sending) return;
    sending = true;
    const email = new FormData(form).get("email");
    void (async () => {
      try {
        const token = check ? await check() : null;
        if (check && !token) {
          ask.dataset.state = "robot";
          return;
        }
        const response = await fetch(form.action, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({
            email: typeof email === "string" ? email : "",
            ...(token ? { turnstile: token } : {}),
          }),
        });
        const { result } = (await response.json()) as { result?: AskResult };
        ask.dataset.state = result ?? "failed";
      } catch {
        ask.dataset.state = "failed";
      } finally {
        sending = false;
      }
    })();
  });
}
