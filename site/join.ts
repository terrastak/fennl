/**
 * Ask for an invite without leaving the page (U57). Without this script the form still posts and
 * the Worker answers with the page marked the same way (`data-state` on `[data-ask]`).
 */
import type { AskResult } from "../shared/inviteRequests";

const ask = document.querySelector<HTMLElement>("[data-ask]");
const form = ask?.querySelector("form");

if (ask && form) {
  let sending = false;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (sending) return;
    sending = true;
    const email = new FormData(form).get("email");
    fetch(form.action, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ email: typeof email === "string" ? email : "" }),
    })
      .then((response) => response.json() as Promise<{ result?: AskResult }>)
      .then(({ result }) => {
        ask.dataset.state = result ?? "failed";
      })
      .catch(() => {
        ask.dataset.state = "failed";
      })
      .finally(() => {
        sending = false;
      });
  });
}
