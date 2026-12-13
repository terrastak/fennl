import "../app/styles/tokens.css";
import "./fonts.css";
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
      "To import a recipe, open it and click the Fennl button in your browser's toolbar. You can close this tab.",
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
  const allow = button("Allow", true, () => {
    void chrome.permissions.request(PHOTO_SITES).then(async (granted) => {
      const connection = granted ? await savedConnection() : null;
      if (connection) {
        allow.disabled = true;
        status.textContent = "Adding the photos…";
        await bringPhotos(connection, jobs);
      }
      await review();
    });
  });
  show(
    el("h2", "See this recipe's photos?"),
    el("p", "This site only lets a browser view its photos."),
    el(
      "p",
      "Allow Fennl's extension to view photos on any site now and in the future? Your browser asks you once.",
    ),
    el("p", "It only views the photos of recipes you import into Fennl.", "muted"),
    allow,
    button("Open it without photos", false, () => void review()),
    status,
  );
}

/**
 * Asked from Fennl's Import page when a link was pasted or dropped and the extension may not
 * open pages yet (U55 part 4): the same permission as photos, explained for links.
 */
function askForLinks() {
  show(
    el("h2", "Read the links you give Fennl"),
    el(
      "p",
      "To read a link you paste or drop on Fennl, the extension opens the page in a tab in the background, as your browser shows it, then closes it. It also brings recipes' photos from sites that only let a browser download them. Your browser asks you once to allow this for any site.",
    ),
    el(
      "p",
      "The extension only opens the pages you give Fennl, and only downloads the photos of recipes in your Fennl account.",
      "muted",
    ),
    button("Allow it for any site", true, () => {
      void chrome.permissions.request(PHOTO_SITES).then((granted) => {
        if (granted) {
          location.href = `${ORIGIN}/import`;
          return;
        }
        finish("Not allowed yet. You can allow it any time: press the Fennl button on a new tab.");
      });
    }),
    button("Not now", false, () => {
      location.href = `${ORIGIN}/import`;
    }),
  );
}

async function start() {
  const asked = new URLSearchParams(location.search).get("for");
  if (asked === "import") {
    const jobs = await waitingImport();
    if (jobs) return askForImport(jobs);
  }
  if (asked === "links") return askForLinks();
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
      "Some sites only let a browser download their photos, so the extension brings them itself: a recipe's photos when you import it, and sharper photos for recipes from Paprika, by itself while your browser is open. Your browser asks you once to allow this for any site.",
    ),
    el("p", "The extension only downloads the photos of recipes in your Fennl account.", "muted"),
    button("Allow photos from any site", true, () => {
      void chrome.permissions.request(PHOTO_SITES).then((granted) => {
        finish(
          granted
            ? "All set. Photos come with the recipes you import."
            : "Photos aren't allowed yet. You can allow them any time: press the Fennl button on a new tab.",
        );
      });
    }),
    button("Not now", false, () => {
      finish(
        "Photos aren't allowed yet. You can allow them any time: press the Fennl button on a new tab.",
      );
    }),
  );
}

void start();
