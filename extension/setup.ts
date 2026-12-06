import "../app/styles/tokens.css";
import {
  PHOTO_SITES,
  bringPhotos,
  forgetWaitingImport,
  reviewPath,
  waitingImport,
  type SentJob,
} from "./capture";
import { ORIGIN, savedConnection, whoAmI } from "./connection";
import { button, el } from "./ui";
import "./popup.css";

// The last step of connecting, on Premium (phase E6): Fennl's connect page moves on to this page
// (extension/background.ts) to ask, once, to bring photos from any site, since some sites (Food
// Network, for one) only let a browser download their photos. Chrome asks only from the
// extension's own pages, after a click, so the question waits for this page's button. "Not now"
// leaves it to the same button in the panel (popup.ts).
//
// The panel also opens it (?for=import) when a site refused Fennl a recipe's photos and the
// extension can't bring them yet: allowed, it brings them and opens the recipe's review.

const app = document.getElementById("app") as HTMLElement;

function show(...nodes: Node[]) {
  app.replaceChildren(el("h1", "Fennl"), ...nodes);
}

function finish(text: string) {
  const status = el("p", text, "done");
  status.setAttribute("role", "status");
  status.tabIndex = -1;
  show(
    status,
    el(
      "p",
      "To import a recipe, open it and click the Fennl button in Chrome's toolbar. You can close this tab.",
    ),
    button("Open Fennl", false, () => {
      location.href = `${ORIGIN}/`;
    }),
  );
  status.focus();
}

/** Asked from an import whose photos the site refused Fennl (the panel kept which drafts). */
function askForImport(jobs: SentJob[]) {
  const review = async () => {
    await forgetWaitingImport();
    location.href = `${ORIGIN}${reviewPath(jobs)}`;
  };
  const status = el("p", undefined, "status done");
  status.setAttribute("role", "status");
  const allow = button("Allow photos from any site", true, () => {
    void chrome.permissions.request(PHOTO_SITES).then(async (granted) => {
      const connection = granted ? await savedConnection() : null;
      if (connection) {
        allow.disabled = true;
        status.textContent = "Bringing the photos…";
        await bringPhotos(connection, jobs);
      }
      await review();
    });
  });
  show(
    el("h2", "Bring this recipe's photos"),
    el(
      "p",
      "This site only lets a browser download its photos, so the extension brings them itself. Chrome asks you once to allow this for any site.",
    ),
    el("p", "The extension only downloads the photos of recipes in your Fennl account.", "muted"),
    allow,
    button("Open it without photos", false, () => void review()),
    status,
  );
}

async function start() {
  if (new URLSearchParams(location.search).get("for") === "import") {
    const jobs = await waitingImport();
    if (jobs) return askForImport(jobs);
  }
  const connection = await savedConnection();
  const result = connection ? await whoAmI(connection) : null;
  const who = el("p");
  if (result?.status === "connected") {
    who.append("Connected as ", el("strong", result.me.name), ` (${result.me.email}).`);
  } else {
    who.append("Connected to Fennl.");
  }
  show(
    who,
    el("h2", "One more step: photos"),
    el(
      "p",
      "Some sites only let a browser download their photos, so the extension brings them itself: a recipe's photos when you import it, and sharper photos for recipes from Paprika, by itself while Chrome is open. Chrome asks you once to allow this for any site.",
    ),
    el("p", "The extension only downloads the photos of recipes in your Fennl account.", "muted"),
    button("Allow photos from any site", true, () => {
      void chrome.permissions.request(PHOTO_SITES).then((granted) => {
        finish(
          granted
            ? "All set. Photos come with the recipes you import."
            : "Photos aren't allowed yet. You can allow them any time from the Fennl button.",
        );
      });
    }),
    button("Not now", false, () => {
      finish("Photos aren't allowed yet. You can allow them any time from the Fennl button.");
    }),
  );
}

void start();
