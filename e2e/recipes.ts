import {
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { PASSWORD, makeCode, useFreshAddress } from "./support";

// Helpers for browser tests that work with recipes (phases C4 to C6).

/** Premium from a code, as beta testers have it. */
export async function premium(context: BrowserContext, baseURL: string) {
  const code = await makeCode(context.request, {
    tier: "individual",
    days: 30,
    allowsSignUp: false,
  });
  const used = await context.request.post("/api/codes/redeem", {
    headers: { origin: baseURL },
    data: { code },
  });
  expect(used.ok()).toBe(true);
}

/** The sync status in the app's frame (the sidebar's or the top bar's, whichever shows). */
export const syncStatus = (page: Page) =>
  page.locator("[data-sync-status]").filter({ visible: true });

/** A recipe's card in the list. */
export const recipeCard = (page: Page, title: string) =>
  page.getByRole("listitem").filter({ hasText: title });

/** The editor's status ("Draft saved · 2 changes", U27 part 3). */
export const editorStatus = (page: Page) => page.locator("[data-editor-status]");

/** The editor's draft is in the account ("Draft saved", "Draft saved · 3 changes"). */
export const DRAFT_SAVED = /^Draft saved/;

/** Adds a recipe with just a title, from the recipe list, and comes back to the list. */
export async function addRecipe(page: Page, title: string) {
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  // In the account, or (Premium, offline) waiting on this device.
  await expect(editorStatus(page)).toHaveText(/^Draft (saved|kept on this device)/);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await page.getByRole("link", { name: "← All recipes" }).click();
  await expect(recipeCard(page, title)).toBeVisible();
}

/** The same account signed in on another device (its own browser storage). */
export async function signInElsewhere(
  browser: Browser,
  baseURL: string,
  email: string,
  device: Record<string, unknown> = {},
): Promise<Page> {
  const context = await browser.newContext({
    ...device,
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  await useFreshAddress(context);
  const page = await context.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "All recipes" })).toBeVisible();
  return page;
}

/**
 * On a recipe's page: opens "Adjust" (amount, another pan, units; phase F1, owner's choice
 * 2026-10-24), does `act` there, then closes it with "Done".
 */
/** One of the quick amounts at the top of the ingredients: "½×", "As written", "2×" or "3×". */
export async function quickScale(page: Page, name: string) {
  await page
    .getByRole("region", { name: "Ingredients" })
    .getByRole("group", { name: "Amount" })
    .getByRole("button", { name, exact: true })
    .click();
}

export async function adjust(page: Page, act: (panel: Locator) => Promise<unknown>) {
  await page.getByRole("button", { name: "Adjust" }).click();
  const panel = page.getByRole("dialog", { name: "Adjust this recipe" });
  await expect(panel).toBeVisible();
  await act(panel);
  await panel.getByRole("button", { name: "Done" }).click();
  await expect(panel).toBeHidden();
}

/** Chooses something from the recipe list's ⋯ menu (U13, U21): Surprise me, Find duplicates (and Trash on a phone); Select moved to the bar (U31), Print these to Select's Print (2026-12-06). */
export async function fromListMenu(page: Page, item: string) {
  await page.getByRole("button", { name: "More actions" }).click();
  const menu = page.getByRole("list", { name: "More actions" });
  await menu
    .getByRole("button", { name: item, exact: true })
    .or(menu.getByRole("link", { name: item, exact: true }))
    .click();
}

/**
 * The Filters button: in the list's bar on a computer (called "More filters" from U17 to U21),
 * where it shows the filter bar (U22), and beside the search box on a phone, where it opens the
 * Filters sheet; `on` is how many filters it says are on.
 */
export const filtersButton = (page: Page, on = 0) =>
  page.getByRole("button", {
    name: new RegExp(`^Filters${on ? ` ${on} on` : ""}$`),
  });

/** Opens the Filters sheet (U13): a phone's. A computer has the filter bar (`openBarMenu`). */
export async function openFilters(page: Page) {
  await page.getByRole("button", { name: /^Filters/ }).click();
  const panel = page.getByRole("dialog", { name: "Filters" });
  await expect(panel).toBeVisible();
  return panel;
}

/** Takes off every filter: the sheet's Clear filters on a phone, the bar's Clear all on a computer. */
export async function clearFilters(page: Page) {
  if (await library(page).isVisible()) {
    await filterBar(page).getByRole("button", { name: "Clear all" }).click();
    await expect(filterBar(page).getByRole("button", { name: /^Remove / })).toHaveCount(0);
    return;
  }
  const panel = await openFilters(page);
  await panel.getByRole("button", { name: "Clear filters" }).click();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
}

/** The filter bar under the list's heading on a computer (U22). */
export const filterBar = (page: Page) => page.getByRole("group", { name: "Filters", exact: true });

/** The filter bar's open menu or panel. */
export const barMenu = (page: Page) => filterBar(page).locator("[data-popup-open]");

const GROUP_NAMES = {
  time: "Time",
  rating: "Rating",
  made: "Last made",
  serves: "Serves",
  ingredients: "Ingredients",
  categories: "Categories",
  by: "Added by",
  more: "More",
} as const;

/**
 * Opens one group's menu in the filter bar ("time", "ingredients"...): from its chip, set or
 * not, or from "+ Add filter" when the groups not set are folded there. With nothing set, Filters
 * shows the bar first.
 */
export async function openBarMenu(page: Page, group: keyof typeof GROUP_NAMES) {
  const bar = filterBar(page);
  // The bar comes with the Filters button, once the list is there.
  await expect(page.getByRole("button", { name: /^Filters/ })).toBeVisible();
  // The chips come out when Filters is pressed (U40), filters set or not.
  if (!(await bar.isVisible())) await page.getByRole("button", { name: /^Filters/ }).click();
  await expect(bar).toBeVisible();
  const chip = bar.locator(`[data-line] button[data-bar-group="${group}"]`).first();
  if ((await chip.count()) > 0) await chip.click();
  else {
    await bar.getByRole("button", { name: "Add filter" }).click();
    await barMenu(page).getByRole("menuitem", { name: GROUP_NAMES[group], exact: true }).click();
  }
  await expect(barMenu(page)).toBeVisible();
  return barMenu(page);
}

/** Chooses one of a filter bar list's choices ("30 min or less"); the menu closes. */
export async function chooseInBar(
  page: Page,
  group: "time" | "rating" | "made" | "serves" | "by",
  choice: string,
) {
  const menu = await openBarMenu(page, group);
  await menu.getByRole("menuitemradio", { name: choice, exact: true }).click();
  await expect(barMenu(page)).toHaveCount(0);
}

/** The count line under the list's heading ("2 recipes", or with what narrows it). */
export const countLine = (page: Page) => page.locator("header [aria-live=polite]").first();

/** The recipe box in the left panel (U17), shown on a computer. */
export const library = (page: Page) => page.getByRole("navigation", { name: "Recipe box" });

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A row of the left panel by its name, whatever its count ("Mexican, 2 recipes"). */
export const libraryRow = (page: Page, name: string) =>
  library(page)
    .getByRole("link", { name: new RegExp(`^${escaped(name)}(\\s*,|$)`) })
    .or(library(page).getByRole("button", { name: new RegExp(`^${escaped(name)}(\\s*,|$)`) }));

/** The sheet with every category, from "All categories" on a phone (U17). */
export const categorySheet = (page: Page) => page.getByRole("dialog", { name: "Categories" });

/**
 * Shows one category's recipes: from the left panel on a computer, from the sheet "All
 * categories" opens on a phone (`path` is its full name, "Diet › Vegetarian", to open the
 * categories it's inside).
 */
export async function showCategory(page: Page, name: string, path = name) {
  if (await library(page).isVisible()) await libraryRow(page, name).click();
  else {
    await page.getByRole("button", { name: "All categories", exact: true }).click();
    const sheet = categorySheet(page);
    for (const outer of path.split(" › ").slice(0, -1)) {
      const show = sheet.getByRole("button", { name: `Show what's in ${outer}` });
      if (await show.isVisible()) await show.click();
    }
    await sheet.getByRole("link", { name: new RegExp(`^${escaped(name)}(\\s*,|$)`) }).click();
    await expect(sheet).toBeHidden();
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(path.split(" › ").at(-1)!);
}

/** Turns "30 minutes or less" on or off: the left panel's switch, or the Filters panel's time. */
export async function toggleQuick(page: Page) {
  if (await library(page).isVisible()) {
    await libraryRow(page, "30 minutes or less").click();
    return;
  }
  const panel = await openFilters(page);
  const group = panel.getByRole("group", { name: "Total time, up to" });
  const on = await group
    .getByRole("button", { name: "30 min", exact: true })
    .getAttribute("aria-pressed");
  await group.getByRole("button", { name: on === "true" ? "Any" : "30 min", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
}

/** The left panel's categories, top to bottom, by name (U17). */
export const panelCategories = (page: Page) =>
  library(page).locator("[data-cat-key] [class*=name]");

/**
 * Drags a category in the left panel with the mouse, stopping over another's top edge, middle
 * or bottom edge (the mouse stays pressed: `page.mouse.up()` drops it).
 */
export async function dragCategory(
  page: Page,
  from: string,
  to: string,
  where: "top" | "middle" | "bottom",
  /** How far right (or left, below 0) the mouse ends up from where it picked the row up. */
  across = 0,
): Promise<void> {
  // No wait for the save: the status line no longer moves the panel (it takes no more height than
  // the logo), and the row is measured where it is now.
  const start = await libraryRow(page, from).boundingBox();
  if (!start) throw new Error(`${from} isn't showing`);
  const x = start.x + start.width / 2;
  await page.mouse.move(x, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, start.y + start.height / 2 + 8, { steps: 3 });
  // The lifted row shows once the drag has started.
  await expect(page.locator("[data-drag-lifted]")).toBeVisible();
  // Measured once the drag has started and the list has settled (the hint pushes it down).
  let target = await libraryRow(page, to).boundingBox();
  for (let tries = 0; tries < 20; tries++) {
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    const now = await libraryRow(page, to).boundingBox();
    if (now && target && now.y === target.y) break;
    target = now;
  }
  if (!target) throw new Error(`${to} isn't showing`);
  const y =
    where === "top"
      ? target.y + 2
      : where === "bottom"
        ? target.y + target.height - 2
        : target.y + target.height / 2;
  await page.mouse.move(x + across, y, { steps: 6 });
}

/**
 * The words in one of the editor's boxes (Ingredients, Directions or Notes; U28, CodeMirror), as
 * shown: one line per typed line, blank lines included, without the "?" marks.
 */
export const boxText = (box: Locator) =>
  box.evaluate((el) =>
    [...el.querySelectorAll(".cm-line")]
      .map((line) => {
        const copy = line.cloneNode(true) as HTMLElement;
        copy.querySelectorAll(".cm-le-q, .cm-placeholder").forEach((q) => q.remove());
        return copy.textContent ?? "";
      })
      .join("\n"),
  );

/** Waits until one of the editor's boxes shows exactly `text`. */
export async function expectBoxText(box: Locator, text: string | RegExp) {
  if (typeof text === "string") await expect.poll(() => boxText(box)).toBe(text);
  else await expect.poll(() => boxText(box)).toMatch(text);
}

/** The editor's Directions text, one line per step (U28: one box on every screen). */
export const directionsText = (page: Page) =>
  boxText(page.getByRole("textbox", { name: "Directions", exact: true }));

/**
 * Selects `words` in a list box (Ingredients, Directions or Notes), as dragging over them would
 * (U49: the toolbar over selected words, ⌘K to link them). `nth`: which time they appear, from 0;
 * -1 for the last.
 */
export async function selectWords(box: Locator, words: string, nth = 0) {
  await box.focus();
  await box.evaluate(
    (el, [wanted, which]) => {
      const found: [Text, number][] = [];
      for (const line of el.querySelectorAll<HTMLElement>(".cm-line")) {
        const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        for (
          let node = walk.nextNode() as Text | null;
          node;
          node = walk.nextNode() as Text | null
        ) {
          for (
            let at = node.data.indexOf(wanted);
            at !== -1;
            at = node.data.indexOf(wanted, at + 1)
          ) {
            found.push([node, at]);
          }
        }
      }
      const hit = found.at(which);
      if (!hit) throw new Error(`No “${wanted}” in the box`);
      const range = document.createRange();
      range.setStart(hit[0], hit[1]);
      range.setEnd(hit[0], hit[1] + wanted.length);
      const selection = getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    },
    [words, nth] as [string, number],
  );
  await expect.poll(() => box.evaluate(() => getSelection()?.toString() ?? "")).toBe(words);
}

/** ⌘K on a Mac, Ctrl+K elsewhere: link the selected words, or type a recipe's name (U49). */
export const linkKey = (page: Page) => page.keyboard.press("ControlOrMeta+k");
