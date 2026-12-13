import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { premium, syncStatus } from "./recipes";
import { bigger, oneRecipe } from "./sharperPhotoFiles";
import { PASSWORD, signUpConfirmed, useFreshAddress } from "./support";

// Phase E5: the browser extension, built for this test server and loaded into Chromium, connects
// to an account from Fennl (by itself since U55 part 5), shows who it's connected to, and can be
// disconnected from either side.

test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, "The extension is for Chrome on a computer");
});

// Each worker builds and loads its own copy (tests run side by side): a shared folder was rebuilt
// by one worker while another's browser was using it, which broke connecting at random.
const EXTENSION = resolve(`dist-extension-test-${process.env.TEST_WORKER_INDEX ?? "0"}`);

/** Chrome names an unpacked extension after its folder: SHA-256 of the path, as letters a–p. */
function unpackedId(path: string): string {
  const hex = createHash("sha256").update(path).digest("hex").slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
}

async function withExtension(baseURL: string): Promise<BrowserContext> {
  const context = await chromium.launchPersistentContext(
    mkdtempSync(join(tmpdir(), "fennl-extension-")),
    {
      headless: true,
      baseURL,
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
        : { channel: "chromium" }),
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
    },
  );
  await useFreshAddress(context);
  return context;
}

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

test.beforeAll(() => {
  execFileSync("node", ["scripts/build-extension.mjs"], {
    // The tests' build: the panel can be told which tab to import (a test can't click
    // Chrome's toolbar). See scripts/build-extension.mjs.
    env: {
      ...process.env,
      FENNL_ORIGIN: "http://localhost:4173",
      FENNL_EXTENSION_TEST: "1",
      FENNL_EXTENSION_OUT: EXTENSION,
    },
    stdio: "pipe",
  });
});

test("connect the extension once, see who it's connected to, and disconnect it", async ({
  baseURL,
}) => {
  test.setTimeout(90_000);
  const context = await withExtension(baseURL!);
  try {
    const popupUrl = `chrome-extension://${unpackedId(EXTENSION)}/popup.html`;
    await signUpConfirmed(context, baseURL!, "June Lee");

    // Not connected yet: the panel offers to connect, which opens Fennl's connect page, which
    // connects it with nothing to press (U55 part 5).
    const popup = await context.newPage();
    await popup.goto(popupUrl);
    await expect(popup.getByText(/Connect Fennl's extension to your account/)).toBeVisible();
    const opened = context.waitForEvent("page");
    await popup.getByRole("button", { name: "Connect to Fennl" }).click();
    const page = await opened;
    await expect(page).toHaveURL(/\/connect-extension$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Connect the Fennl extension" }),
    ).toBeVisible();
    await expect(page.getByText(/^Connected\. You can close this tab/)).toBeVisible();
    await expectAccessible(page);

    // The panel knows who it's connected to, and what the plan imports.
    const panel = await context.newPage();
    await panel.goto(popupUrl);
    await expect(panel.getByText("Connected as June Lee")).toBeVisible();
    await expect(
      panel.getByText(/Free plan · Imports recipe text\. Photos come with Premium\./),
    ).toBeVisible();
    await expectAccessible(panel);

    // Opened again, it says it's connected and adds no second connection.
    await page.reload();
    await expect(page.getByText(/^Connected\./)).toBeVisible();
    await page.goto("/settings/devices");
    const list = page.getByRole("list", { name: "Connected extensions" });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText(/Extension in Chrome on \w+/);

    // Disconnected in Settings: the panel says so and offers to connect again.
    await list.getByRole("button", { name: /Disconnect/ }).click();
    await expect(page.getByText("No extension is connected.")).toBeVisible();
    await panel.reload();
    await expect(panel.getByText(/isn't connected any more/)).toBeVisible();
  } finally {
    await context.close();
  }
});

test("disconnecting from the extension, and Fennl without it", async ({ baseURL, page }) => {
  test.setTimeout(90_000);
  const context = await withExtension(baseURL!);
  try {
    await signUpConfirmed(context, baseURL!, "Sam Park");
    const connect = await context.newPage();
    await connect.goto("/connect-extension");
    await expect(connect.getByText(/^Connected\./)).toBeVisible();

    // "Not you?" (U55 part 5): Fennl asks first, offering to sign in as someone else.
    const panel = await context.newPage();
    const popupUrl = `chrome-extension://${unpackedId(EXTENSION)}/popup.html`;
    await panel.goto(popupUrl);
    await expect(panel.getByText("Connected as Sam Park")).toBeVisible();
    const opened = context.waitForEvent("page");
    await panel.getByRole("button", { name: "Not you?" }).click();
    const switching = await opened;
    await expect(switching).toHaveURL(/\/connect-extension\?switch$/);
    await expect(switching.getByRole("button", { name: "Sign in as someone else" })).toBeVisible();
    await expectAccessible(switching);
    await switching.getByRole("button", { name: "Connect as Sam Park" }).click();
    await expect(switching.getByText(/^Connected\./)).toBeVisible();

    // "Not you?" closed the panel as it opened Fennl: open it again.
    const again = await context.newPage();
    await again.goto(popupUrl);
    await expect(again.getByText("Connected as Sam Park")).toBeVisible();
    await again.getByRole("button", { name: "Disconnect" }).click();
    await expect(again.getByText("Disconnected.")).toBeVisible();
    await connect.goto("/settings/devices");
    await expect(connect.getByText("No extension is connected.")).toBeVisible();
    // Disconnected by the person: Fennl doesn't connect it again by itself.
    await connect.goto("/import");
    // A soft line at the top says so; Not now shrinks it to a chip by the title, which opens it.
    const notice = connect.getByRole("region", { name: "Fennl’s extension" });
    await expect(notice).toContainText("Fennl’s extension isn’t connected to your account.");
    await notice.getByRole("button", { name: "Not now" }).click();
    const chip = connect.getByRole("button", { name: "Fennl’s extension isn’t connected" });
    await expect(notice).toHaveCount(0);
    await connect.reload();
    await chip.click();
    await expect(notice.getByRole("button", { name: "Connect it" })).toBeVisible();
  } finally {
    await context.close();
  }

  // A browser without the extension is offered its own store.
  await page.goto("/connect-extension");
  await expect(
    page.getByText(/Fennl’s extension for Chrome isn’t in the Chrome Web Store yet\./),
  ).toBeVisible();
});

test("signing in from the connect page comes back to it", async ({ browser, baseURL }) => {
  const made = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    baseURL: baseURL!,
  });
  await useFreshAddress(made);
  const email = await signUpConfirmed(made, baseURL!);
  await made.close();

  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    baseURL: baseURL!,
  });
  await useFreshAddress(context);
  const page = await context.newPage();
  await page.goto("/connect-extension");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fconnect-extension$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/connect-extension$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Connect the Fennl extension" }),
  ).toBeVisible();
  await context.close();
});

/** A recipe site, served by the test from the test set's saved pages. */
const SITE = "https://recipes.fennl-test.example";

async function connect(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto("/connect-extension");
  await expect(page.getByText(/^Connected\./)).toBeVisible();
  await page.close();
}

// U55 part 4: the Import page knows how the extension in this browser stands, and says so only
// when something needs fixing. Since U55 part 5 it connects one that isn't by itself.
test("set up on Import: Fennl connects its button by itself, then says nothing once it's ready", async ({
  baseURL,
}) => {
  test.setTimeout(90_000);
  const context = await withExtension(baseURL!);
  try {
    await signUpConfirmed(context, baseURL!, "June Lee");
    const page = await context.newPage();
    // Just added, the button opens Import with ?setup (U60): added, connected by itself, and the
    // pin step open (this Chromium says it isn't pinned), with Skip; then You're set, Got it.
    await page.goto("/import?setup");
    const setup = page.getByRole("region", { name: "Import any recipe website in one click" });
    await expect(setup.locator("[data-step='add']")).toHaveAttribute("data-state", "done");
    await expect(setup.locator("[data-step='connect']")).toHaveText(/Connected to your account/);
    const pin = setup.locator("[data-step='pin']");
    await expect(pin).toHaveAttribute("data-state", "open");
    await expect(pin).toContainText("then Pin beside Fennl");
    await pin.getByRole("button", { name: "Skip" }).click();
    // Every step stays in view, ticked, with You're set under them (owner's choice 2026-12-13).
    await expect(setup.locator("[data-step][data-state='done']")).toHaveCount(3);
    const ready = setup.getByRole("status");
    await expect(ready).toContainText("You’re set. Try it on a recipe you love.");
    await expect(ready).toContainText("Open any recipe site and press the Fennl button");
    await ready.getByRole("button", { name: "Got it" }).click();
    await expect(setup).toHaveCount(0);
    await expect(syncStatus(page)).toHaveText("Saved to cloud");
    await page.goto("/settings/devices");
    const list = page.getByRole("list", { name: "Connected extensions" });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await page.goto("/import");
    await expect(page.getByRole("heading", { level: 1, name: "Import" })).toBeVisible();
    await expect(page.locator("[data-extension-status]")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Fennl’s extension" })).toHaveCount(0);
    await expect(setup).toHaveCount(0);
  } finally {
    await context.close();
  }
});

// U55 part 4: a link pasted on the Import page is read through the extension, which opens the
// page out of sight, reads it and closes it; a recipe Fennl is sure of then saves by itself.
test("a link pasted on Import is read through Fennl's button", async ({ baseURL }) => {
  test.setTimeout(90_000);
  const context = await withExtension(baseURL!);
  try {
    await signUpConfirmed(context, baseURL!, "June Lee");
    await connect(context);
    // A tab the extension opens itself isn't routed by the test, so the page comes from a small
    // web server of the test's own, as a real site would.
    const site = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(readFileSync("test_pages/tasteofhome-big-soft-ginger-cookies.html"));
    });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
    const { port } = site.address() as AddressInfo;
    const page = await context.newPage();
    await page.goto("/import");
    await expect(syncStatus(page)).toHaveText("Saved to cloud");
    const url = `http://127.0.0.1:${port}/big-soft-ginger-cookies`;
    await page.evaluate((link) => {
      const data = new DataTransfer();
      data.setData("text/plain", link);
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
    }, url);
    const row = page.getByRole("region", { name: `From a link: ${url}` });
    await expect(row).toContainText("Saved Big Soft Ginger Cookies.", { timeout: 60_000 });
    // The tab it read the page in is gone.
    await expect.poll(() => context.pages().some((p) => p.url() === url)).toBe(false);

    // A link right-clicked with "Import to Fennl" opens /import?link=… (U55 part 5): the same row,
    // and the address put back to /import.
    const again = `${url}?again`;
    await page.goto(`/import?link=${encodeURIComponent(again)}`);
    await expect(page.getByRole("region", { name: `From a link: ${again}` })).toBeVisible();
    await expect(page).toHaveURL(/\/import$/);
    site.close();
  } finally {
    await context.close();
  }
});

/**
 * The panel opened on a page it imports at once (U55 part 5): resolves with the Fennl tab it
 * opens (waited for only once the panel's own tab exists).
 */
async function importedFrom(context: BrowserContext, url: string): Promise<Page> {
  const panel = await context.newPage();
  const opened = context.waitForEvent("page");
  await panel.goto(
    `chrome-extension://${unpackedId(EXTENSION)}/popup.html?target=${encodeURIComponent(url)}`,
  );
  return opened;
}

/** The panel, as if its button were clicked on the tab showing `url`. */
async function panelFor(context: BrowserContext, url: string) {
  const panel = await context.newPage();
  await panel.goto(
    `chrome-extension://${unpackedId(EXTENSION)}/popup.html?target=${encodeURIComponent(url)}`,
  );
  return panel;
}

test("import the page you're on: Fennl saves a recipe it's sure of and opens it, with Undo", async ({
  baseURL,
}) => {
  test.setTimeout(90_000);
  const context = await withExtension(baseURL!);
  try {
    await signUpConfirmed(context, baseURL!, "June Lee");
    await connect(context);
    await context.route(`${SITE}/**`, (route) =>
      route.fulfill({
        contentType: "text/html",
        path: "test_pages/tasteofhome-big-soft-ginger-cookies.html",
      }),
    );
    const recipe = await context.newPage();
    await recipe.goto(`${SITE}/big-soft-ginger-cookies`);

    // Clicking the button imports it straight away: its recipe data costs nothing (U55 part 5).
    const opened = importedFrom(context, `${SITE}/big-soft-ginger-cookies`);
    // The page publishes its recipe data and nothing needs checking (U55 part 2): saved, and the
    // recipe opens with "Saved from …" and Undo at the top.
    const saved = await opened;
    await expect(saved).toHaveURL(/\/recipes\/[0-9a-f-]{36}\?saved$/, { timeout: 30_000 });
    await expect(
      saved.getByRole("heading", { level: 1, name: "Big Soft Ginger Cookies" }),
    ).toBeVisible();
    const strip = saved.locator("[data-saved-strip]");
    await expect(strip).toContainText("Saved from tasteofhome.com.");
    await expectAccessible(saved);
    // Undo removes it completely: not in the recipe box, nor in Trash.
    await strip.getByRole("button", { name: "Undo" }).click();
    await expect(saved).toHaveURL((url) => url.pathname === "/");
    await expect(saved.getByRole("link", { name: /Big Soft Ginger Cookies/ })).toHaveCount(0);
    await saved.goto("/trash");
    await expect(saved.getByText("Big Soft Ginger Cookies")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("pages are read as the browser shows them, and the panel says what went wrong", async ({
  baseURL,
}) => {
  test.setTimeout(90_000);
  const context = await withExtension(baseURL!);
  try {
    await signUpConfirmed(context, baseURL!, "Sam Park");
    await connect(context);
    const recipeData = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: "Drawn by a Script Stew",
      recipeIngredient: ["2 carrots", "1 onion"],
      recipeInstructions: [{ "@type": "HowToStep", text: "Simmer it all." }],
    });
    await context.route(`${SITE}/**`, (route) => {
      const url = route.request().url();
      // The recipe data only exists once the page's script has run, as on many sites.
      const body = url.endsWith("/drawn")
        ? `<!DOCTYPE html><html><head><title>Stew</title></head><body><h1>Stew</h1><script>
const data = document.createElement("script");
data.type = "application/ld+json";
data.textContent = ${JSON.stringify(recipeData)};
document.head.append(data);
</script></body></html>`
        : "<!DOCTYPE html><html><head><title>A story</title></head><body><p>No recipe here.</p></body></html>";
      return route.fulfill({ contentType: "text/html", body });
    });

    const drawn = await context.newPage();
    await drawn.goto(`${SITE}/drawn`);
    const opened = importedFrom(context, `${SITE}/drawn`);
    const review = await opened;
    await expect(
      review.getByRole("heading", { level: 1, name: "Drawn by a Script Stew" }),
    ).toBeVisible({ timeout: 30_000 });

    const story = await context.newPage();
    await story.goto(`${SITE}/story`);
    // Too little to hold a recipe: never sent to the AI, so tried at once.
    const storyPanel = await panelFor(context, `${SITE}/story`);
    // Something wrong: the larger window, one sentence and Close (U61).
    await expect(storyPanel.getByRole("heading", { name: "No recipe here" })).toBeVisible();
    await expect(storyPanel.getByRole("alert")).toHaveText(
      "Fennl couldn't find a recipe on this page.",
    );
    await expect(storyPanel.getByRole("button", { name: "Close" })).toBeVisible();
    await expect(storyPanel.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await expectAccessible(storyPanel);
  } finally {
    await context.close();
  }
});

/**
 * A recipe whose photo is only on a made-up site, which Fennl's server can't reach: like Food
 * Network's photo server, which refuses anything that isn't a browser.
 */
async function siteRefusingServers(context: BrowserContext) {
  const recipeData = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: "Black Cocoa Crinkle Cookies",
    image: `${SITE}/photos/crinkle.png`,
    recipeIngredient: ["1 cup flour", "1/2 cup black cocoa"],
    recipeInstructions: [{ "@type": "HowToStep", text: "Mix, roll in sugar, bake." }],
  });
  await context.route(`${SITE}/**`, (route) =>
    route.request().url().endsWith(".png")
      ? route.fulfill({ path: "test_images/Image_chocchip.png" })
      : route.fulfill({
          contentType: "text/html",
          body: `<!DOCTYPE html><html><head><title>Cookies</title><script type="application/ld+json">${recipeData}</script></head><body><h1>Cookies</h1></body></html>`,
        }),
  );
  const recipe = await context.newPage();
  await recipe.goto(`${SITE}/crinkle-cookies`);
}

/** Saved by itself (U55 part 2) with the photo the browser brought, its cover. */
async function photoSaved(page: Page) {
  await expect(
    page.getByRole("heading", { level: 1, name: "Black Cocoa Crinkle Cookies" }),
  ).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("[data-saved-strip]")).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Black Cocoa Crinkle Cookies", exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

/** Has the tests' build, which may read any site already, ask for photos as a real install would. */
async function askForPhotos(page: Page) {
  await page.evaluate(() =>
    (
      globalThis as unknown as {
        chrome: { storage: { local: { set(items: object): Promise<void> } } };
      }
    ).chrome.storage.local.set({ testAskForPhotos: true }),
  );
}

test("Premium: the extension brings photos from sites that refuse servers", async ({ baseURL }) => {
  test.setTimeout(120_000);
  const context = await withExtension(baseURL!);
  try {
    await signUpConfirmed(context, baseURL!, "June Lee");
    await premium(context, baseURL!);
    await connect(context);
    await siteRefusingServers(context);

    // The tests' build may read any site already, so the panel doesn't ask, and imports at once.
    // The window closing while it adds the photo (a click elsewhere) doesn't cut it off: the
    // background script finishes it (U61, owner's report 2026-12-13).
    const panel = await context.newPage();
    const opened = context.waitForEvent("page");
    await panel.goto(
      `chrome-extension://${unpackedId(EXTENSION)}/popup.html?target=${encodeURIComponent(`${SITE}/crinkle-cookies`)}`,
    );
    await panel
      .getByText("Adding the photos…")
      .waitFor()
      .then(() => panel.close())
      .catch(() => undefined);
    await photoSaved(await opened);

    // A page without recipe data would use one of the month's AI imports: the panel says so
    // first, with Import with AI and Cancel (U55 part 5, owner's choice 2026-12-09).
    const STORIES = "https://stories.fennl-test.example";
    await context.route(`${STORIES}/**`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!DOCTYPE html><html><head><title>Stew</title></head><body><article><h1>Grandma's stew</h1><p>${"We made this every winter, with carrots, onions and a long slow simmer. ".repeat(4)}</p></article></body></html>`,
      }),
    );
    const story = await context.newPage();
    await story.goto(`${STORIES}/stew`);
    const asking = await panelFor(context, `${STORIES}/stew`);
    await expect(asking.getByRole("heading", { name: "This page needs AI" })).toBeVisible();
    await expect(
      asking.getByText("This page doesn't publish a recipe in a form Fennl can read without AI."),
    ).toBeVisible();
    await expect(
      asking.getByText("This will use 1 AI import. You have 300 remaining this month."),
    ).toBeVisible();
    await expect(asking.getByRole("button", { name: "Import with AI" })).toBeVisible();
    await expectAccessible(asking);
    // Cancel closes the panel, sometimes before the click has finished being reported: the
    // check that counts is that it closed.
    await asking
      .getByRole("button", { name: "Cancel" })
      .click()
      .catch(() => undefined);
    await expect.poll(() => asking.isClosed()).toBe(true);

    // Settings › Devices, Pages that need AI: Never. The button then says so instead of asking.
    const settings = await context.newPage();
    await settings.goto("/settings/devices");
    await settings.getByRole("radio", { name: "Never" }).check();
    await expect(syncStatus(settings)).toHaveText("Saved to cloud");
    await expect
      .poll(async () => (await settings.request.get("/api/auth/get-session")).json())
      .toMatchObject({ user: { extensionAi: "never" } });
    const never = await panelFor(context, `${STORIES}/stew`);
    await expect(
      never.getByText("You've turned off AI imports for Fennl's extension."),
    ).toBeVisible();
    await expect(never.getByRole("button", { name: "Import with AI" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("Premium: connecting asks once to bring photos, as its last step", async ({ baseURL }) => {
  test.setTimeout(90_000);
  const context = await withExtension(baseURL!);
  try {
    await signUpConfirmed(context, baseURL!, "June Lee");
    // The tests' build may read any site already: have it ask as a real install would.
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${unpackedId(EXTENSION)}/popup.html`);
    await askForPhotos(panel);

    // Free keeps no photos, so connecting ends on Fennl's page.
    const page = await context.newPage();
    await page.goto("/connect-extension");
    await expect(page.getByText(/^Connected\. You can close this tab/)).toBeVisible();
    await panel.reload();
    await expect(panel.getByText("Connected as June Lee")).toBeVisible();
    await expect(page).toHaveURL(/\/connect-extension$/);

    // On Premium, the tab moves on to the extension's own page to ask.
    await premium(context, baseURL!);
    await panel.reload();
    await panel.getByRole("button", { name: "Disconnect" }).click();
    await expect(panel.getByText("Disconnected.")).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(/^chrome-extension:\/\/[a-p]+\/setup\.html$/);
    await expect(
      page.getByRole("heading", { level: 2, name: "One more step: photos" }),
    ).toBeVisible();
    await expect(page.getByText("Connected as June Lee")).toBeVisible();
    await expectAccessible(page);

    await page.getByRole("button", { name: "Not now" }).click();
    await expect(page.getByRole("status")).toHaveText(/^Photos aren't allowed yet\./);
    // The panel still offers it, pressed where there's nothing to import (U61).
    await panel.reload();
    await expect(
      panel.getByText("Allow Fennl's extension to view photos on any site now and in the future?"),
    ).toBeVisible();
    await expect(panel.getByRole("button", { name: "Allow", exact: true })).toBeVisible();

    // Chrome doesn't ask the tests' build, which has the permission already: it says yes.
    await page.reload();
    await page.getByRole("button", { name: "Allow photos from any site" }).click();
    await expect(page.getByRole("status")).toHaveText(/^All set\./);
    await expectAccessible(page);
    await page.getByRole("button", { name: "Open Fennl" }).click();
    await expect(page).toHaveURL((url) => url.origin === new URL(baseURL!).origin);
  } finally {
    await context.close();
  }
});

test("Premium without the photo permission: a site refusing Fennl's server is offered", async ({
  baseURL,
}) => {
  test.setTimeout(120_000);
  const context = await withExtension(baseURL!);
  try {
    await signUpConfirmed(context, baseURL!, "June Lee");
    await premium(context, baseURL!);
    await connect(context);
    await siteRefusingServers(context);

    // Asked for before the panel opens on the recipe, which then imports at once.
    const first = await context.newPage();
    await first.goto(`chrome-extension://${unpackedId(EXTENSION)}/popup.html`);
    await askForPhotos(first);
    await first.close();
    const panel = await panelFor(context, `${SITE}/crinkle-cookies`);
    await expect(panel.getByRole("heading", { name: "See this recipe's photos?" })).toBeVisible();
    await expect(panel.getByText("This site only lets a browser view its photos.")).toBeVisible();
    await expectAccessible(panel);

    // Chrome's question comes from a tab of the extension's, which then finishes the import.
    const opened = context.waitForEvent("page");
    await panel.getByRole("button", { name: "Allow" }).click();
    const setup = await opened;
    await expect(setup).toHaveURL(/\/setup\.html\?for=import$/);
    await expect(
      setup.getByRole("heading", { level: 2, name: "See this recipe's photos?" }),
    ).toBeVisible();
    await expectAccessible(setup);
    await setup.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(setup).toHaveURL(/\/recipes\/[\w-]+\?saved$/, { timeout: 30_000 });
    await photoSaved(setup);
  } finally {
    await context.close();
  }
});

// U44 part 2: a site refusing Fennl's server (locally, every site: SHARPER_PHOTOS_FETCH=off), the
// extension fetches the sharper photo of a recipe imported from Paprika from the person's Chrome,
// by itself, and Fennl puts it in place.
test("Premium: the extension fetches the sharper photo a site refused Fennl's server", async ({
  baseURL,
}) => {
  test.setTimeout(150_000);
  const context = await withExtension(baseURL!);
  try {
    await signUpConfirmed(context, baseURL!, "June Lee");
    await premium(context, baseURL!);
    await connect(context);
    const page = await context.newPage();
    await page.goto("/import");
    await expect(syncStatus(page)).toHaveText("Saved to cloud");
    const { file, photo } = oneRecipe(`${SITE}/photos/fajitas.jpg`);
    const sharp = await bigger(page, photo);
    let fromBrowser = 0;
    await context.route(`${SITE}/**`, (route) => {
      fromBrowser += 1;
      return route.fulfill({ contentType: "image/jpeg", body: sharp });
    });

    // Imported; Fennl's server is turned away, so the photo waits for the extension.
    const refused = page.waitForResponse(
      (res) => /\/api\/sharper-photos\/[^/]+\/photo$/.test(res.url()) && res.status() === 204,
      { timeout: 60_000 },
    );
    await page.locator("[data-import-choose]").setInputFiles({
      name: "My Recipes.paprikarecipes",
      mimeType: "application/zip",
      buffer: file,
    });
    await refused;

    // The extension wakes (here, told to now): it fetches the photo and hands it to Fennl.
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${unpackedId(EXTENSION)}/popup.html`);
    await panel.evaluate(() =>
      (
        globalThis as unknown as {
          chrome: { runtime: { sendMessage(message: unknown): Promise<unknown> } };
        }
      ).chrome.runtime.sendMessage({ type: "testFetchSharperPhotos" }),
    );
    await expect
      .poll(
        async () =>
          ((await (await page.request.get("/api/sharper-photos/due")).json()) as { due: unknown[] })
            .due.length,
        { timeout: 30_000 },
      )
      .toBe(1);
    expect(fromBrowser).toBe(1);

    // Fennl, open again, checks it's the same picture and bigger, and puts it in place.
    const replaced = page.waitForRequest(
      (request) =>
        /\/api\/sharper-photos\/[^/]+\/done$/.test(request.url()) &&
        request.postDataJSON()?.result === "replaced",
      { timeout: 60_000 },
    );
    await page.goto("/");
    await replaced;
  } finally {
    await context.close();
  }
});
