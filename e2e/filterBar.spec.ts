import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  barMenu,
  chooseInBar,
  countLine,
  filterBar,
  filtersButton,
  library,
  libraryRow,
  openBarMenu,
  openFilters,
  recipeCard,
  showCategory,
  syncStatus,
  toggleQuick,
} from "./recipes";
import { useOwnAccount } from "./support";

// U22: on a computer, Filters shows small chips (owner's choices 2026-11-06): what is set as
// chips with a menu and an ✕, the groups not set after them, then Clear all. U40 (owner's
// choices 2026-12-04): Filters opens and closes them, between Select and Filters; the line beside
// Filters fills first, then up to two lines above it, so nothing folds into "+N more" and the
// cards never move (the groups not set fold into "+ Add filter" only when three lines can't hold
// them, and only then lines go below). A phone keeps its Filters sheet. The four sample recipes
// are:
//   Green Chile Stew (Mexican, Soups; 125 min; serves 6; from Nana; has cumin)
//   Buttermilk Pancakes (Breakfast; 30 min; serves 4; has nutrition)
//   Black Bean Tacos with Lime Crema (Mexican, Diet › Vegetarian; 30 min; serves 4)
//   Lemon Olive Oil Cake (Desserts › Cakes; 60 min; serves 10)

test.skip(({ isMobile }) => isMobile, "A phone keeps the Filters sheet (checked at the end)");

async function addSamples(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /sample recipes to try/ }).click();
  await expect(recipeCard(page, "Lemon Olive Oil Cake")).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
}

async function noAccessibilityProblems(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const titles = (page: Page) =>
  page.getByRole("region", { name: /^\d+ recipes?$/ }).locator("[id^=card-title-]");

/** Everything in the bar's row of chips: set chips, groups not set, + Add filter, +N more. */
const chips = (page: Page) => filterBar(page).locator("[data-line] > :not([data-bar-clear])");

/** A chip's button by its words for screen readers ("45 min or less", "With lime (added)"). */
const chip = (page: Page, name: string) =>
  filterBar(page).getByRole("button", { name, exact: true });

/** Waits for the chips to finish sliding, and the browser to lay out and paint what changed. */
async function painted(page: Page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== "running"),
  );
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

/** How many lines of chips the bar shows. */
async function lines(page: Page) {
  await painted(page);
  return chips(page).evaluateAll(
    (all) => new Set(all.map((e) => Math.round(e.getBoundingClientRect().top))).size,
  );
}

/** Where the first recipe card starts on the page. */
async function cardsTop(page: Page) {
  await painted(page);
  return page
    .locator("#recipe-results [id^=card-title-]")
    .first()
    .evaluate((e) => e.getBoundingClientRect().top + window.scrollY);
}

/** Whether every line of chips is inside the list's header, and the page doesn't scroll sideways. */
async function fitsAcross(page: Page) {
  await painted(page);
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('header [role="group"][aria-label="Filters"]');
    const header = bar?.closest("header")?.getBoundingClientRect();
    const lines = [...(bar?.querySelectorAll<HTMLElement>("[data-line]") ?? [])];
    const page = document.documentElement;
    return (
      !!header &&
      lines.length > 0 &&
      lines.every((line) => {
        const box = line.getBoundingClientRect();
        return box.left >= header.left - 0.5 && box.right <= header.right + 0.5;
      }) &&
      page.scrollWidth <= page.clientWidth
    );
  });
}

/** The mockup's six filters (bar-1024.png and the others): a category the samples have. */
const SIX =
  "/?time=45&made=old&with=Demerara%20brown%20sugar&without=fresh%20cilantro&also=mexican&photo=1";

test("Filters shows the bar, a choice makes a chip, its ✕ and Clear all take filters away", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await addSamples(page);
  const bar = filterBar(page);
  const button = filtersButton(page);

  // Thin lines between the bar's three jobs: choosing | filtering | the order (2026-12-05).
  await expect(page.locator("[data-list-bar] [data-divider]")).toHaveCount(2);

  // Nothing set: Filters shows the groups, each with its menu, and hides them again.
  await expect(bar).toHaveCount(0);
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(button).toHaveAttribute("aria-controls", (await bar.getAttribute("id"))!);
  await expect(chips(page)).toHaveText([
    "Time",
    "Rating",
    "Last made",
    "Serves",
    "Ingredients",
    "Categories",
    "More",
  ]);
  // The count line still says what the list is when nothing is set.
  await expect(countLine(page)).toContainText("4 recipes");
  await button.click();
  await expect(bar).toHaveCount(0);
  await expect(button).toHaveAttribute("aria-expanded", "false");

  // Escape closes a group's menu and goes back to its chip.
  await button.click();
  const time = chip(page, "Time");
  await time.click();
  await expect(time).toHaveAttribute("aria-expanded", "true");
  await expect(barMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(barMenu(page)).toHaveCount(0);
  await expect(time).toBeFocused();

  // 45 minutes or less: a chip saying so, the list narrowed, the line under the heading just
  // the count, and Filters counting it.
  await chooseInBar(page, "time", "45 min or less");
  await expect(chip(page, "45 min or less")).toBeVisible();
  await expect(chips(page).first()).toHaveText("45 min or less");
  await expect(titles(page)).toHaveText([
    "Black Bean Tacos with Lime Crema",
    "Buttermilk Pancakes",
  ]);
  await expect(countLine(page)).toHaveText("2 recipes");
  await expect(filtersButton(page, 1)).toBeVisible();
  await expect(page).toHaveURL(/time=45/);
  // Its ✕ takes it away; the bar stays where it was pressed open, showing the groups.
  await bar.getByRole("button", { name: "Remove 45 min or less" }).click();
  await expect(titles(page)).toHaveCount(4);
  await expect(page).not.toHaveURL(/time=/);
  await expect(chip(page, "Time")).toBeVisible();

  // Ingredients: each word its own chip, the whole words in its title and its name.
  let menu = await openBarMenu(page, "ingredients");
  const withBox = menu.getByRole("textbox", { name: "With these ingredients" });
  await withBox.fill("Demerara brown sugar");
  await withBox.press("Enter");
  await expect(withBox).toHaveValue("");
  await expect(menu.getByText("Demerara brown sugar", { exact: true })).toBeVisible();
  await expect(countLine(page)).toHaveText("0 recipes");
  // Its chip shows at once, while the menu stays open where it was (owner's choice 2026-12-05).
  const demerara = chip(page, "With Demerara brown sugar");
  await expect(demerara).toBeVisible();
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(demerara).toBeVisible();
  await expect(demerara).toHaveAttribute("title", "With Demerara brown sugar");
  await expect(demerara).toHaveText(/With\s*Demerara brown sugar/);
  menu = await openBarMenu(page, "ingredients");
  await menu.getByRole("textbox", { name: "With these ingredients" }).fill("lime");
  await menu.getByRole("textbox", { name: "With these ingredients" }).press("Enter");
  await page.keyboard.press("Escape");
  await expect(bar.getByRole("button", { name: /^With / })).toHaveText([
    /With\s*Demerara brown sugar/,
    /With\s*lime/,
  ]);
  await bar.getByRole("button", { name: "Remove With Demerara brown sugar" }).click();
  await expect(titles(page)).toHaveText(["Black Bean Tacos with Lime Crema"]);
  await expect(bar.getByRole("button", { name: /^With / })).toHaveText([/With\s*lime/]);

  // Clear all takes every filter but the category (and the search words).
  await showCategory(page, "Mexican");
  await chooseInBar(page, "time", "30 min or less");
  await expect(titles(page)).toHaveText(["Black Bean Tacos with Lime Crema"]);
  await page.getByRole("searchbox", { name: "Search recipes" }).fill("tacos");
  await bar.getByRole("button", { name: "Clear all" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mexican");
  await expect(page.getByRole("searchbox", { name: "Search recipes" })).toHaveValue("tacos");
  await expect(bar.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await expect(page).not.toHaveURL(/time=|with=/);
  await page.getByRole("searchbox", { name: "Search recipes" }).fill("");
  await expect(titles(page)).toHaveText(["Black Bean Tacos with Lime Crema", "Green Chile Stew"]);
});

/** How many lines of chips are above the line beside Filters, and below it (U40). */
async function lineCounts(page: Page) {
  await painted(page);
  return page.evaluate(() => {
    const filters = [...document.querySelectorAll("header button")]
      .find((button) => button.textContent?.trim().startsWith("Filters"))!
      .getBoundingClientRect();
    const lines = [
      ...document.querySelectorAll('header [role="group"][aria-label="Filters"] [data-line]'),
    ].map((line) => line.getBoundingClientRect());
    return {
      above: lines.filter((box) => box.bottom <= filters.top).length,
      below: lines.filter((box) => box.top >= filters.bottom).length,
    };
  });
}

test("Every filter that's on shows, on lines above, and the cards move only when three lines can't hold them", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await addSamples(page);
  const bar = filterBar(page);
  const six = [
    "45 min or less",
    "Not made in the last 90 days",
    "With Demerara brown sugar",
    "Without fresh cilantro",
    "Also in Mexican",
    "Has a photo",
  ];

  // The mockup's six filters in a laptop window: each shows (no "+N more"), up to two lines above
  // the one beside Filters, inside the header, and what's under the header stays where it was.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(SIX);
  await expect(countLine(page)).toContainText("0 recipes");
  // Nothing matches all six, so what's under the header is measured.
  const headerBottom = () =>
    page.locator("main header").evaluate((header) => header.getBoundingClientRect().bottom);
  const closed = await headerBottom();
  await filtersButton(page, 6).click();
  for (const name of six) await expect(chip(page, name)).toBeVisible();
  await expect(bar.getByRole("button", { name: /more filters?$/ })).toHaveCount(0);
  let counts = await lineCounts(page);
  expect(counts.above).toBeGreaterThan(0);
  expect(counts.above).toBeLessThanOrEqual(2);
  expect(counts.below).toBe(0);
  expect(await fitsAcross(page)).toBe(true);
  expect(Math.abs((await headerBottom()) - closed)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: test.info().outputPath("six-1280.png") });

  // A small window (1024 px): still each one shows and nothing is cut off; what three lines
  // can't hold goes on below.
  await page.setViewportSize({ width: 1024, height: 800 });
  for (const name of six) await expect(chip(page, name)).toBeVisible();
  await expect(bar.getByRole("button", { name: /more filters?$/ })).toHaveCount(0);
  expect((await lineCounts(page)).above).toBeLessThanOrEqual(2);
  expect(await fitsAcross(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("six-1024.png") });

  // A big window: fewer lines. Three filters take one or two: the line beside Filters is full to
  // the brim at 1920 px since the cards or list switch joined the bar (U43; spec.md U40 knew the
  // chips' line would have that much less room), so a font a pixel wider wraps the last chip.
  await page.setViewportSize({ width: 1920, height: 1000 });
  for (const name of six) await expect(chip(page, name)).toBeVisible();
  expect((await lineCounts(page)).above).toBeLessThanOrEqual(1);
  expect(await fitsAcross(page)).toBe(true);
  await page.goto("/?time=45&with=Demerara%20brown%20sugar&photo=1");
  await filtersButton(page, 3).click();
  await expect(chip(page, "With Demerara brown sugar")).toBeVisible();
  expect(await lines(page)).toBeLessThanOrEqual(2);
  expect((await lineCounts(page)).below).toBe(0);
  expect(await fitsAcross(page)).toBe(true);

  // Adding filters: the cards stay put while the lines above hold them; then the groups not set
  // fold into + Add filter, and only after that lines go below, the cards moving down by them.
  // Ingredients nobody has keep every recipe in the list, so there are always cards to measure
  // (ten at most, the most a list of ingredients takes).
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/?without=quince");
  await filtersButton(page, 1).click();
  await expect(chip(page, "Without quince")).toBeVisible();
  await expect(titles(page)).toHaveCount(4);
  const start = await cardsTop(page);
  const words = [
    "smoked paprika paste",
    "pomegranate molasses",
    "preserved lemon rind",
    "black garlic cloves",
    "candied angelica",
    "sumac berries",
    "dried barberries",
    "fermented black beans",
    "yuzu kosho paste",
  ];
  let wentBelow = false;
  for (const word of words) {
    const menu = await openBarMenu(page, "ingredients");
    const box = menu.getByRole("textbox", { name: "Without these ingredients" });
    await box.fill(word);
    await box.press("Enter");
    // Its chip shows at once, while the menu is still open.
    await expect(chip(page, `Without ${word}`)).toBeVisible();
    const before = await cardsTop(page);
    await page.keyboard.press("Escape");
    counts = await lineCounts(page);
    expect(counts.above).toBeLessThanOrEqual(2);
    const top = await cardsTop(page);
    if (counts.below === 0) {
      expect(Math.abs(top - start)).toBeLessThanOrEqual(1);
      expect(Math.abs(before - start)).toBeLessThanOrEqual(1);
    } else {
      wentBelow = true;
      // Only once the groups not set have folded away; each line below one row of chips: 26px
      // tall with an 8px gap.
      await expect(bar.getByRole("button", { name: "Add filter" })).toBeVisible();
      expect(top - start).toBeGreaterThan(counts.below * 28);
      expect(top - start).toBeLessThan(counts.below * 40);
    }
  }
  expect(wentBelow).toBe(true);
  for (const word of words) await expect(chip(page, `Without ${word}`)).toBeVisible();
  expect(await fitsAcross(page)).toBe(true);
});

test("Add to quick searches from a menu, the changed saved search's chip, and accessibility", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await addSamples(page);
  const bar = filterBar(page);

  // The Time menu adds its choice to the left panel's quick searches.
  await chooseInBar(page, "time", "45 min or less");
  let menu = await openBarMenu(page, "time");
  await expect(menu.getByRole("menuitemradio", { name: "45 min or less" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  const add = menu.getByRole("button", { name: /quick searches: 45 minutes or less$/ });
  await expect(add).toHaveText(/Add to quick searches$/);
  await add.click();
  await expect(add).toHaveAttribute("aria-pressed", "true");
  await expect(libraryRow(page, "45 minutes or less")).toBeVisible();
  await page.keyboard.press("Escape");
  await bar.getByRole("button", { name: "Clear all" }).click();
  await expect(titles(page)).toHaveCount(4);

  // A saved search changed from the bar: the filter added since shows "+" and a dashed edge,
  // and says "(added)" to screen readers.
  await toggleQuick(page);
  await page.getByRole("button", { name: "Save as quick search" }).click();
  await page.getByLabel("Name of this search").fill("Quick dinners");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quick dinners");
  await expect(chip(page, "30 min or less")).toBeVisible();
  menu = await openBarMenu(page, "ingredients");
  await menu.getByRole("textbox", { name: "With these ingredients" }).fill("lime");
  await menu.getByRole("textbox", { name: "With these ingredients" }).press("Enter");
  await page.keyboard.press("Escape");
  const added = chip(page, "With lime (added)");
  await expect(added).toBeVisible();
  await expect(added).toHaveText(/^\+\s*With\s*lime/);
  expect(await added.evaluate((e) => getComputedStyle(e.closest("[data-chip]")!).borderStyle)).toBe(
    "dashed",
  );
  // The saved search's own filter isn't marked.
  await expect(chip(page, "30 min or less")).toBeVisible();
  await expect(page.getByText("Edited", { exact: true })).toBeVisible();
  await expect(countLine(page)).toHaveText("1 recipe");

  // No accessibility problems with a menu open, nor with the bar alone.
  menu = await openBarMenu(page, "ingredients");
  await expect(menu.getByText("lime", { exact: true })).toBeVisible();
  await noAccessibilityProblems(page);
  await page.keyboard.press("Escape");
  await openBarMenu(page, "time");
  await noAccessibilityProblems(page);
  await page.keyboard.press("Escape");
  await noAccessibilityProblems(page);
});

test("The focus is never lost, a click right after a change lands, and only Filters or Select puts the chips away", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await addSamples(page);
  const bar = filterBar(page);
  await chooseInBar(page, "time", "45 min or less");
  await chooseInBar(page, "serves", "6 or more");

  // Tab out of a menu carries on through the bar: past its last item to what follows its chip.
  await chip(page, "45 min or less").click();
  await expect(barMenu(page)).toBeVisible();
  for (let i = 0; i < 4 && (await barMenu(page).count()) > 0; i++) await page.keyboard.press("Tab");
  await expect(barMenu(page)).toHaveCount(0);
  const removeTime = bar.getByRole("button", { name: "Remove 45 min or less" });
  await expect(removeTime).toBeFocused();
  // Shift+Tab from its first item goes back to its chip.
  await chip(page, "Serves 6 or more").click();
  await expect(barMenu(page)).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(barMenu(page)).toHaveCount(0);
  await expect(chip(page, "Serves 6 or more")).toBeFocused();

  // A chip's ✕ by keyboard: the focus goes on to the next chip.
  await removeTime.focus();
  await page.keyboard.press("Enter");
  await expect(chip(page, "45 min or less")).toHaveCount(0);
  await expect(chip(page, "Serves 6 or more")).toBeFocused();

  // A word added while the menu is open makes its chip at once, moving the others; a click on
  // another chip then closes the menu and opens that chip's.
  const menu = await openBarMenu(page, "ingredients");
  await menu.getByRole("textbox", { name: "With these ingredients" }).fill("cumin");
  await menu.getByRole("textbox", { name: "With these ingredients" }).press("Enter");
  await chip(page, "Rating").click();
  await expect(chip(page, "Rating")).toHaveAttribute("aria-expanded", "true");
  await expect(barMenu(page).getByRole("menuitemradio", { name: "Any" })).toBeVisible();
  await expect(chip(page, "With cumin")).toBeVisible();
  await page.keyboard.press("Escape");

  // Emptied from the bar, it stays; filters set and taken away elsewhere change it, and it stays
  // out until Filters puts it away (U40).
  await bar.getByRole("button", { name: "Clear all" }).click();
  await expect(chip(page, "Time")).toBeVisible();
  await toggleQuick(page);
  await expect(chip(page, "30 min or less")).toBeVisible();
  await toggleQuick(page);
  await expect(chip(page, "Time")).toBeVisible();
  await filtersButton(page).click();
  await expect(bar).toHaveCount(0);

  // Select puts the chips away and its options take their place, without "Save as quick
  // search"; Filters, while choosing, ends choosing and brings the chips back.
  await toggleQuick(page);
  await filtersButton(page, 1).click();
  await expect(bar).toBeVisible();
  const select = page.getByRole("button", { name: "Select", exact: true });
  const saveSearch = page.getByRole("button", { name: "Save as quick search" });
  await expect(saveSearch).toBeVisible();
  // A thin line between Save as quick search and Select too (2026-12-05).
  await expect(page.locator("[data-list-bar] [data-divider]")).toHaveCount(3);
  await select.click();
  await expect(bar).toHaveCount(0);
  await expect(select).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Select all" })).toBeVisible();
  await expect(saveSearch).toHaveCount(0);
  await filtersButton(page, 1).click();
  await expect(bar).toBeVisible();
  await expect(select).toHaveAttribute("aria-pressed", "false");
  await expect(saveSearch).toBeVisible();
});

test("A phone-sized window keeps the Filters sheet, with no bar", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await addSamples(page);
  await page.setViewportSize({ width: 412, height: 860 });
  await expect(library(page)).toBeHidden();
  const sheet = await openFilters(page);
  await expect(sheet.getByRole("group", { name: "Total time, up to" })).toBeVisible();
  await expect(filterBar(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  // Back to a computer's width, the bar is what Filters shows.
  await page.setViewportSize({ width: 1280, height: 860 });
  await filtersButton(page).click();
  await expect(filterBar(page)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Filters" })).toHaveCount(0);
});
