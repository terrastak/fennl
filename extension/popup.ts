import type { ExtensionMe } from "../shared/extension";
import { CONNECT_PATH } from "../shared/extension";
import "../app/styles/tokens.css";
import "./fonts.css";
import { ORIGIN, disconnect, savedConnection, whoAmI, type Connection } from "./connection";
import {
  PHOTO_SITES,
  FINISH_IMPORT,
  capturePage,
  keepWaitingImport,
  photosAllowed,
  photosRefused,
  problemText,
  reviewPath,
  sendPage,
  type SentJob,
} from "./capture";
import { recipeName } from "./recipeName";
import { button, el, fennlMark } from "./ui";
import { AI_PAUSED_TEXT, aiResetText } from "../app/limits/limitText";
import { webImportCost } from "../shared/webImportCost";
import type { CapturedPage } from "./capture";
import "./popup.css";

// The toolbar button's panel (phase E5). Since U61 (owner's choices 2026-12-13): pressed on a
// recipe, only a small window saying it's importing ("Importing Classic Lemon Bars", what it's
// doing and a thin bar), which closes by itself as Fennl opens the recipe. The larger window only
// when the person has to choose (the page needs an AI import; the site only lets a browser view
// its photos) or something went wrong (one sentence, Close, and Try again where it could help).
// Pressed where there's nothing to import (Fennl itself, a new tab, the browser's own pages): who
// it's connected to, the plan, Open Fennl and Disconnect. Not connected: Connect to Fennl, on any
// page.
//
// Clicking the button on a page imports it straight away when that's free (owner's choice
// 2026-12-09); when it would use one of the month's AI imports (no recipe data, or data missing
// its ingredients or directions), the panel says so first, with Import with AI and Cancel; at once
// when the household has no monthly limit (owner's choice 2026-12-11).

const app = document.getElementById("app") as HTMLElement;

// The tab is opened before the panel closes: closing at once could cancel the opening, so the
// tab sometimes never came (seen in the browser tests on a busy machine, 2026-12-08).
async function openTab(url: string) {
  await chrome.tabs.create({ url }).catch(() => {});
  window.close();
}

function openFennl(path: string) {
  return openTab(`${ORIGIN}${path}`);
}

/** The larger window: Fennl's mark and a title, then what it says. */
function show(title: string, ...nodes: Node[]) {
  document.body.className = "";
  const head = el("div", undefined, "head");
  head.append(fennlMark(), el("h1", title));
  app.replaceChildren(head, ...nodes);
}

function showConnect(note?: string) {
  const parts: Node[] = [];
  if (note) parts.push(el("p", note, "note"));
  parts.push(
    el(
      "p",
      "Connect Fennl's extension to your account to import recipes from the pages you visit. You never type your password here.",
    ),
    button("Connect to Fennl", true, () => openFennl(CONNECT_PATH)),
  );
  show("Fennl", ...parts);
}

function planText(me: ExtensionMe): string {
  if (!me.importPages) return "Importing pages needs Premium.";
  if (me.photos) return "Imports recipes and their photos.";
  return "Imports recipe text. Photos come with Premium.";
}

const TIER_NAMES: Record<ExtensionMe["tier"], string> = {
  free: "Free plan",
  individual: "Premium",
  household: "Premium (household)",
};

/** Pressed where there's nothing to import: about the extension and the account. */
function showAccount(connection: Connection, me: ExtensionMe, canViewPhotos: boolean) {
  const who = el("p", undefined, "who");
  // "Not you?" (U55 part 5): disconnects and opens Fennl, which offers to sign in as someone else.
  const notYou = el("button", "Not you?", "link");
  notYou.type = "button";
  notYou.addEventListener("click", () => {
    void disconnect(connection, false).then(() => openFennl(`${CONNECT_PATH}?switch`));
  });
  who.append(
    "Connected as ",
    el("strong", me.name),
    el("span", ` (${me.email})`, "muted"),
    " ",
    notYou,
  );
  const plan = el("p");
  plan.append(el("strong", TIER_NAMES[me.tier]), ` · ${planText(me)}`);
  const parts: Node[] = [];
  if (me.importPages) {
    parts.push(el("p", "Open a recipe on any website and press the Fennl button to import it."));
  }
  parts.push(who, plan);
  if (!me.importPages) {
    parts.push(button("See plans in Fennl", true, () => openFennl("/account")));
  } else if (me.photos && !canViewPhotos) {
    // Normally asked as the last step of connecting (setup.html); here for anyone who said "Not
    // now" or connected before. Chrome's question may close this panel; nothing is lost that way.
    parts.push(
      el("p", "Allow Fennl's extension to view photos on any site now and in the future?", "note"),
      button("Allow", true, () => {
        void chrome.permissions.request(PHOTO_SITES).then((granted) => {
          if (granted) showAccount(connection, me, true);
        });
      }),
    );
  }
  parts.push(
    button("Open Fennl", false, () => openFennl("/")),
    button("Disconnect", false, () => {
      void disconnect(connection, true).then(() => showConnect("Disconnected."));
    }),
  );
  show("Fennl", ...parts);
}

/** The small window while it imports: what, what it's doing, and a thin bar. */
function showImporting(page: CapturedPage) {
  document.body.className = "small";
  const name = recipeName(page.html);
  // "Importing" small above the name, which wraps onto a second line when long (U61).
  const what = el("p", undefined, "what");
  what.append(el("span", "Importing", "eyebrow"), el("span", name ?? "This page", "name"));
  const step = el("p", undefined, "step");
  step.setAttribute("role", "status");
  const fill = el("div", undefined, "fill");
  const track = el("div", undefined, "track");
  track.append(fill);
  const text = el("div", undefined, "importingText");
  text.append(what, step, track);
  const row = el("div", undefined, "importing");
  row.append(fennlMark(), text);
  if (name) row.title = name;
  app.replaceChildren(row);
  return (words: string, done: number) => {
    step.textContent = words;
    fill.style.width = `${done}%`;
  };
}

/** Problems that trying again could fix. */
const WORTH_RETRYING = new Set(["offline", "failed", "ai_unavailable", "rate_limited"]);

/** Something went wrong: one plain sentence, Close, and Try again where it could help. */
function showProblem(problem: string, retry: () => void) {
  const words = el("p", problemText(problem as Parameters<typeof problemText>[0]));
  words.setAttribute("role", "alert");
  const close = () => window.close();
  show(
    problem === "no_recipe" ? "No recipe here" : "Couldn't import this page",
    words,
    ...(WORTH_RETRYING.has(problem)
      ? [button("Try again", true, retry), button("Close", false, close)]
      : [button("Close", true, close)]),
  );
}

/**
 * Sends the page and opens Fennl on it, in the small window. Photos: brought from the browser
 * ("view"), or, on Premium without the permission ("offer"), checked and asked about when the
 * site refuses Fennl's server.
 */
async function importPage(
  connection: Connection,
  page: CapturedPage,
  photos: "view" | "offer" | "none",
) {
  const step = showImporting(page);
  step("Reading the page…", 30);
  const sent = await sendPage(connection, page);
  if (sent.ok) {
    const hasPhotos = sent.jobs.some((job) => job.photos.length > 0);
    if (photos === "view" && hasPhotos) {
      // Finished by the background script, which carries on if this window closes (U61).
      step("Adding the photos…", 65);
      await chrome.runtime.sendMessage({ type: FINISH_IMPORT, jobs: sent.jobs }).catch(() => {});
      step("Opening it in Fennl…", 95);
      return window.close();
    } else if (photos === "offer" && hasPhotos) {
      step("Adding the photos…", 65);
      if (await photosRefused(connection, sent.jobs)) return askToViewPhotos(sent.jobs);
    }
    step("Opening it in Fennl…", 95);
    return openFennl(reviewPath(sent.jobs));
  }
  if (sent.problem === "not_connected") {
    return showConnect("This extension isn't connected any more. Connect it again to carry on.");
  }
  showProblem(sent.problem, () => void importPage(connection, page, photos));
}

/**
 * The site only lets a browser view its photos: asked once. Chrome's question is asked from a tab
 * of the extension's own (setup.html), which then adds the photos and opens the recipe, since the
 * question may close this panel.
 */
async function askToViewPhotos(jobs: SentJob[]) {
  await keepWaitingImport(jobs);
  show(
    "See this recipe's photos?",
    el("p", "This site only lets a browser view its photos."),
    el("p", "Allow Fennl's extension to view photos on any site now and in the future?", "note"),
    button("Allow", true, () => {
      void openTab(chrome.runtime.getURL("setup.html?for=import"));
    }),
    button("Open it without photos", false, () => openFennl(reviewPath(jobs))),
  );
}

/**
 * Reading this page would use one of the month's AI imports: said first, with Import with AI and
 * Cancel; or, when none are left or they're paused, why it can't be read now. With no monthly
 * limit there's nothing to warn about, so it imports at once (owner's choice 2026-12-11).
 */
function askAboutAi(
  connection: Connection,
  me: ExtensionMe,
  page: CapturedPage,
  cost: "page" | "fill",
  photos: "view" | "offer" | "none",
) {
  const ai = me.aiImports;
  const open = !ai?.paused && !ai?.usedUp;
  const max = ai?.max ?? null;
  const why =
    cost === "page"
      ? "This page doesn't publish a recipe in a form Fennl can read without AI."
      : "This website is difficult for Fennl to read without AI.";
  const close = () => window.close();
  const title = "This page needs AI";
  if (me.aiPages === "never") {
    return show(
      title,
      el("p", why),
      el("p", "You've turned off AI imports for Fennl's extension.", "note"),
      button("Close", true, close),
      button("Change this in Settings", false, () => openFennl("/settings/devices")),
    );
  }
  // Settings › Devices (U55 part 5): always read such pages; or no monthly limit to warn about.
  if (open && (me.aiPages === "always" || (ai && max === null))) {
    return importPage(connection, page, photos);
  }
  if (!open && ai) {
    return show(
      title,
      el("p", why),
      el("p", ai.paused ? AI_PAUSED_TEXT : aiResetText(ai), "note"),
      button("Close", true, close),
    );
  }
  const uses =
    ai && max !== null
      ? `This will use 1 AI import. You have ${Math.max(0, max - ai.used).toLocaleString()} remaining this month.`
      : "This will use 1 AI import.";
  show(
    title,
    el("p", why),
    el("p", uses, "note"),
    button("Import with AI", true, () => void importPage(connection, page, photos)),
    button("Cancel", false, close),
  );
}

async function start() {
  const connection = await savedConnection();
  if (!connection) return showConnect();
  const result = await whoAmI(connection);
  switch (result.status) {
    case "connected": {
      const me = result.me;
      const canViewPhotos = await photosAllowed();
      // Pressed on a page: imported straight away when that's free; asked first when it would
      // use an AI import. Fennl's own pages and the browser's show the account instead.
      const page = me.importPages ? await capturePage() : null;
      if (!page || "problem" in page) return showAccount(connection, me, canViewPhotos);
      const photos = me.photos ? (canViewPhotos ? "view" : "offer") : "none";
      const cost = me.importWithAi ? webImportCost(page.html, page.url) : "free";
      if (cost !== "free") return askAboutAi(connection, me, page, cost, photos);
      return importPage(connection, page, photos);
    }
    case "not_connected":
      return showConnect("This extension isn't connected any more. Connect it again to carry on.");
    case "password_change_required":
      return show(
        "Fennl",
        el("p", "Choose a new password in Fennl first."),
        button("Open Fennl", true, () => openFennl("/")),
      );
    case "offline":
      return show(
        "Fennl",
        el("p", "Fennl can't be reached right now. Check your connection, then try again."),
        button("Try again", true, () => void start()),
      );
  }
}

void start();
