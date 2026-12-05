import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { keys } from "./keys";
import {
  dragCategory,
  library,
  libraryRow,
  panelCategories,
  premium,
  recipeCard,
  showCategory,
  signInElsewhere,
  syncStatus,
} from "./recipes";
import { useOwnAccount } from "./support";

// Phase C7: categories.

async function noAccessibilityProblems(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

async function addSamples(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /sample recipes to try/ }).click();
  await expect(recipeCard(page, "Lemon Olive Oil Cake")).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
}

/** The category tree on the Categories page, as "path" lines in order. */
const treeRows = (page: Page) =>
  page.getByRole("list", { name: "Your categories" }).locator("li > div");
const undoStatus = (page: Page) => page.getByRole("status").filter({ hasText: /\.$/ }).first();

/** The recipe cards' titles, in the order shown. */
const cardTitles = (page: Page) =>
  page.getByRole("region", { name: /^\d+ recipes?$/ }).getByRole("listitem");
/** The category picked in the left panel (U17). */
const picked = (page: Page) => library(page).locator('[aria-current="page"]');

test("A category tree built, changed and undone with the keyboard", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/categories");
  await expect(page.getByRole("heading", { level: 1, name: "Categories" })).toBeVisible();
  await expect(page.getByText("No categories yet.")).toBeVisible();
  const key = page.keyboard;

  const box = page.getByLabel("New category");
  await box.focus();
  await key.type("Desserts > Cakes");
  await key.press("Enter");
  await expect(undoStatus(page)).toHaveText("Added Desserts › Cakes.");
  await key.type("Soups");
  await key.press("Enter");
  await expect(treeRows(page)).toHaveText([
    /^Desserts1? ?0 recipes/,
    /^Cakes0 recipes/,
    /^Soups0 recipes/,
  ]);

  // Rename Cakes.
  await page.getByRole("button", { name: "Rename Desserts › Cakes" }).focus();
  await key.press("Enter");
  await expect(page.getByLabel("New name for Cakes")).toBeFocused();
  await key.press(keys.selectAll);
  await key.type("Layer cakes");
  await key.press("Enter");
  await expect(undoStatus(page)).toHaveText("Renamed Cakes to Layer cakes.");
  await expect(page.getByRole("button", { name: "Rename Desserts › Layer cakes" })).toBeFocused();

  // Move it to the top level, then undo.
  await page.getByRole("button", { name: "Move Desserts › Layer cakes" }).click();
  await expect(page.getByLabel("Move Layer cakes into")).toBeFocused();
  await page.getByLabel("Move Layer cakes into").selectOption({ label: "The top level" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(undoStatus(page)).toHaveText("Moved Layer cakes into the top level.");
  await expect(page.getByRole("button", { name: "Rename Layer cakes" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Rename Desserts › Layer cakes" })).toBeVisible();

  // Delete Desserts (and what's inside it), then bring it back.
  await page.getByRole("button", { name: "Delete Desserts", exact: true }).click();
  await expect(page.getByText("Delete Desserts and the 1 category inside it?")).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(undoStatus(page)).toHaveText("Deleted Desserts.");
  await expect(page.getByRole("button", { name: /Rename Desserts/ })).toHaveCount(0);
  await noAccessibilityProblems(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Rename Desserts › Layer cakes" })).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // Kept in the account.
  await page.reload();
  await expect(page.getByRole("button", { name: "Rename Desserts › Layer cakes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rename Soups" })).toBeVisible();
});

test("Many recipes filed at once, with a preview, a count and undo; the list filters", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await addSamples(page);

  // Select in the list's bar (U31), Change category's one list of categories.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const bulk = page.getByRole("group", { name: "Selected recipes" });
  await page.getByRole("checkbox", { name: "Green Chile Stew" }).check();
  await page.getByRole("checkbox", { name: "Black Bean Tacos with Lime Crema" }).check();
  await expect(page.getByText(/^2 (of 4 )?selected$/)).toBeVisible();

  await bulk.getByRole("button", { name: "Change category" }).click();
  const add = page.getByRole("combobox", { name: "New category" });
  await add.fill("Weeknight");
  await expect(page.getByRole("option", { name: "New category: Weeknight" })).toBeVisible();
  await add.press("Enter");
  await expect(undoStatus(page)).toHaveText("Added 2 recipes to Weeknight.");
  await noAccessibilityProblems(page);

  // Adding again to one already there: only the new one counts.
  await page.keyboard.press("Escape");
  await page.getByRole("checkbox", { name: "Buttermilk Pancakes" }).check();
  await bulk.getByRole("button", { name: "Change category" }).click();
  const weeknight = page.getByRole("checkbox", { name: "Weeknight" });
  await expect(weeknight).toHaveAttribute("aria-checked", "mixed");
  await weeknight.click();
  await expect(undoStatus(page)).toHaveText("Added 1 recipe to Weeknight.");
  // The list, opening left of Change category since U36, lies over Undo until it's closed.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(undoStatus(page)).toHaveText("Undone.");

  // The filter, kept in the address.
  // Pressing Select again ends choosing (U36).
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await showCategory(page, "Weeknight");
  await expect(cardTitles(page)).toHaveText([/Black Bean Tacos/, /Green Chile Stew/]);
  await expect(page).toHaveURL(/\?category=Weeknight$/);
  await page.reload();
  await expect(cardTitles(page)).toHaveCount(2);
  await expect(picked(page)).toHaveText(/^Weeknight/);
  await showCategory(page, "Desserts");
  await expect(cardTitles(page)).toHaveText([/Lemon Olive Oil Cake/]);
  // Every recipe is filed, so the left panel offers no "Not in a category"; the address still can.
  await expect(libraryRow(page, "Not in a category")).toHaveCount(0);
  await page.goto("/?category=__unfiled");
  // Just the count, nothing more (U21).
  await expect(page.locator("header [aria-live=polite]").first()).toHaveText(/^0 recipes( ·.*)?$/);
  await expect(page.getByText("Every recipe is in a category.")).toHaveCount(0);
  await expect(page.getByText("No recipes found.")).toHaveCount(0);
  await page.getByRole("button", { name: "Show all categories" }).click();
  await expect(cardTitles(page)).toHaveCount(4);

  // Taken out again, many at once.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await bulk.getByRole("button", { name: /^(Select all|All)$/ }).click();
  await bulk.getByRole("button", { name: "Change category" }).click();
  // Two of the four are in Weeknight: a dash; a tap adds the other two, a second takes all out.
  await page.getByRole("checkbox", { name: "Weeknight" }).click();
  await expect(undoStatus(page)).toHaveText("Added 2 recipes to Weeknight.");
  await page.getByRole("checkbox", { name: "Weeknight" }).click();
  await expect(undoStatus(page)).toHaveText("Took 4 recipes out of Weeknight.");
  await expect(recipeCard(page, "Green Chile Stew")).not.toContainText("Weeknight");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
});

test("A recipe's categories, chosen in the editor by typing", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await addSamples(page);
  await page.getByRole("link", { name: /Buttermilk Pancakes/ }).click();
  await page.getByRole("link", { name: "Edit recipe" }).click();

  // On a laptop (U27) "+ Add a category" opens a flyout with a box to find or add one.
  const chips = page.getByRole("list", { name: "This recipe's categories" });
  await expect(chips.getByRole("listitem")).toHaveText(["Breakfast×Take out of Breakfast"]);
  await page.getByRole("button", { name: "Add a category" }).click();
  const box = page.getByRole("combobox", { name: "Find or add a category" });
  await expect(box).toBeFocused();
  await box.fill("cak");
  const options = page.getByRole("listbox", { name: "Categories" }).getByRole("option");
  await expect(options).toHaveText([/^Desserts › Cakes/, "New category: “cak”"]);
  // No row is picked until ↑ or ↓ picks one.
  await expect(box).not.toHaveAttribute("aria-activedescendant");
  await box.press("ArrowDown");
  await box.press("ArrowDown");
  await box.press("ArrowUp");
  await box.press("Enter");
  await expect(chips.getByRole("listitem")).toHaveCount(2);
  await expect(chips).toContainText("Desserts › Cakes");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await expect(box).toBeFocused();
  await noAccessibilityProblems(page);

  await page.getByRole("button", { name: "Take out of Breakfast" }).click();
  await expect(chips.getByRole("listitem")).toHaveText([
    "Desserts › Cakes×Take out of Desserts › Cakes",
  ]);
  await page.getByRole("button", { name: "Done" }).first().click();

  // The recipe page's categories lead to the list, filtered; each level is its own link
  // (owner's choice 2026-10-25): "Cakes" for Desserts › Cakes, "Desserts" for every dessert.
  const above = page.getByRole("list", { name: "Categories" });
  await expect(above).toHaveText("Desserts › Cakes");
  await above.getByRole("link", { name: "Desserts › Cakes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Cakes" })).toBeVisible();
  await expect(picked(page)).toHaveText(/^Cakes/);
  await expect(cardTitles(page)).toHaveText([/Buttermilk Pancakes/, /Lemon Olive Oil Cake/]);
  await page.goBack();
  await above.getByRole("link", { name: "Desserts", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Desserts" })).toBeVisible();
  await expect(picked(page)).toHaveText(/^Desserts/);
  await expect(cardTitles(page)).toHaveText([/Buttermilk Pancakes/, /Lemon Olive Oil Cake/]);
});

test("On a laptop, the category flyout ticks, finds and makes categories", async ({
  page,
  context,
  baseURL,
}) => {
  // U27 (owner's choices 2026-11-21): ticking adds or takes out at once, typing narrows the list,
  // "New category" only when no category has that name, Escape or a click outside closes it.
  await useOwnAccount(context, baseURL!);
  await addSamples(page);
  await page.getByRole("link", { name: /Buttermilk Pancakes/ }).click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  // The flyout is measured below, so first the list boxes finish loading (until then a stand-in
  // shows their words, laid out as the boxes will be: listEditor.spec.ts checks).
  await expect(page.locator('[data-list][aria-busy="true"]')).toHaveCount(0);
  const chips = page.getByRole("list", { name: "This recipe's categories" });
  const add = page.getByRole("button", { name: "Add a category" });
  await expect(add).toHaveAttribute("aria-expanded", "false");
  await add.click();
  await expect(add).toHaveAttribute("aria-expanded", "true");
  const flyout = page.getByRole("dialog", { name: "Add a category" });
  const list = flyout.getByRole("listbox", { name: "Categories" });
  // The person's categories as the left panel's tree: Cakes inside Desserts, Breakfast ticked.
  const tree = list.getByRole("group", { name: "Your categories" }).getByRole("option");
  await expect(tree.filter({ hasText: "Breakfast" })).toHaveAttribute("aria-selected", "true");
  await expect(tree.filter({ hasText: "Cakes" })).toHaveAccessibleName("Desserts › Cakes");
  await expect(flyout.getByText("For one inside another")).toHaveCount(0);
  await noAccessibilityProblems(page);

  // Ticking with the mouse: the chips follow; ticking again takes it out.
  await tree.filter({ hasText: "Mexican" }).click();
  await expect(chips).toContainText("Mexican");
  await tree.filter({ hasText: "Breakfast" }).click();
  await expect(chips.getByRole("listitem")).toHaveText(["Mexican×Take out of Mexican"]);

  // Typing: the match in bold, New category last, with the hint under it; the panel keeps the size
  // it had just before (the suggestions can arrive after it opens, on a slow machine).
  const box = flyout.getByRole("combobox", { name: "Find or add a category" });
  const height = (await flyout.boundingBox())!.height;
  await box.fill("mex");
  await expect(list.getByRole("option")).toHaveText([/^Mexican/, "New category: “mex”"]);
  await expect(list.locator("mark")).toHaveText("Mex");
  await expect(flyout.getByText("For one inside another: Desserts › Cakes")).toBeVisible();
  await expect(box).toHaveAccessibleDescription("For one inside another: Desserts › Cakes");
  expect(Math.round((await flyout.boundingBox())!.height)).toBe(Math.round(height));
  // A name a category already has: no New row.
  await box.fill("mexican");
  await expect(list.getByRole("option")).toHaveText([/^Mexican/]);
  await expect(flyout.getByText("For one inside another")).toHaveCount(0);
  // Enter with no row picked only ever adds: Mexican, already on the recipe, stays.
  await box.press("Enter");
  await expect(list.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await expect(chips).toContainText("Mexican");
  // It adds the first match not ticked yet.
  await box.fill("break");
  await box.press("Enter");
  await expect(chips).toContainText("Breakfast");
  // A row picked with ↓: Enter then takes it out.
  await box.press("ArrowDown");
  await box.press("Enter");
  await expect(chips).not.toContainText("Breakfast");
  // One inside another, made by typing ›.
  await box.fill("Desserts > Pies");
  await box.press("Enter");
  await expect(chips).toContainText("Desserts › Pies");
  await expect(box).toHaveValue("");

  // Escape closes it, back on its button; a click outside closes it too.
  await box.press("Escape");
  await expect(flyout).toHaveCount(0);
  await expect(add).toBeFocused();
  await add.click();
  await expect(flyout).toBeVisible();
  await page.getByRole("heading", { level: 1, name: "Edit recipe" }).click();
  await expect(flyout).toHaveCount(0);
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
});

test("Premium: category changes sync between devices", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const email = await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/categories");
  await page.getByLabel("New category").fill("Holidays > Thanksgiving");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  // Saved here first (the bar says so), then sent.
  await expect(undoStatus(page)).toHaveText("Added Holidays › Thanksgiving.");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  const phone = await signInElsewhere(browser, baseURL!, email);
  await phone.goto("/categories");
  await phone.getByRole("button", { name: "Rename Holidays › Thanksgiving" }).click();
  await phone.getByLabel("New name for Thanksgiving").fill("Friendsgiving");
  await phone.getByRole("button", { name: "Save" }).click();
  await expect(undoStatus(phone)).toHaveText("Renamed Thanksgiving to Friendsgiving.");
  await expect(syncStatus(phone)).toHaveText("Saved to cloud");
  await phone.context().close();

  // The laptop fetches when it opens.
  await page.reload();
  await expect(page.getByRole("button", { name: "Rename Holidays › Friendsgiving" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rename Holidays › Thanksgiving" })).toHaveCount(0);
});

test("A recipe's categories, changed from its page with Change", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await addSamples(page);
  await page.getByRole("link", { name: /Buttermilk Pancakes/ }).click();

  // The categories above the title, with Change after them (owner's choice 2026-10-25). On a
  // computer it opens the editor's panel of ticks, under the line's start, so it stays put as the
  // line grows (owner's choices 2026-12-05).
  const above = page.getByRole("list", { name: "Categories" });
  await expect(above).toHaveText("Breakfast");
  const change = page.getByRole("button", { name: "Change categories" });
  await change.click();
  const panel = page.getByRole("dialog", { name: "Categories" });
  await expect(panel).toBeVisible();
  const box = panel.getByRole("combobox", { name: "Find or add a category" });
  await expect(box).toBeFocused();
  const panelAt = await panel.boundingBox();
  // A suggestion ticked stays where it is, ticked, until the panel closes, so nothing under it
  // moves beneath the pointer (owner's choice 2026-12-05).
  const suggested = panel
    .getByRole("group", { name: "Suggested from similar recipes" })
    .getByRole("option", { name: /Mexican/ });
  const soups = panel
    .getByRole("group", { name: "Your categories" })
    .getByRole("option", { name: /Soups/ });
  await expect(suggested).toBeVisible();
  const soupsAt = await soups.boundingBox();
  await suggested.click();
  await expect(above.getByRole("listitem")).toHaveText(["Breakfast", "Mexican"]);
  await expect(suggested).toHaveAttribute("aria-selected", "true");
  expect(await soups.boundingBox()).toEqual(soupsAt);
  await suggested.click();
  await expect(above).toHaveText("Breakfast");
  await box.fill("Weekend");
  await panel.getByRole("option", { name: /New category: “Weekend”/ }).click();
  await expect(above.getByRole("listitem")).toHaveText(["Breakfast", "Weekend"]);
  // The panel didn't move as the category was added (Change moved along the line).
  const panelNow = await panel.boundingBox();
  expect([panelNow?.x, panelNow?.y]).toEqual([panelAt?.x, panelAt?.y]);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  await box.fill("");
  await panel.getByRole("option", { name: /Breakfast/ }).click();
  await expect(above).toHaveText("Weekend");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(change).toBeFocused();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // None left: "Add a category" in its place.
  await change.click();
  await panel.getByRole("option", { name: /Weekend/ }).click();
  await expect(above).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Add a category" })).toBeVisible();
});

test("Categories put in order by dragging in the left panel, and with Move up and down", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  // Tall enough that no row is at the panel's bottom edge, where holding scrolls the list.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/categories");
  for (const path of ["Entrees", "Bars", "Desserts > Cakes", "Christmas"]) {
    await page.getByLabel("New category").fill(path);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByLabel("New category")).toHaveValue("");
  }
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.goto("/");
  // A to Z to start with.
  await expect(panelCategories(page)).toHaveText(["Bars", "Christmas", "Desserts", "Entrees"]);

  // Between two moves it there (with no hint or message since U18).
  await dragCategory(page, "Entrees", "Christmas", "top");
  await page.mouse.up();
  await expect(panelCategories(page)).toHaveText(["Bars", "Entrees", "Christmas", "Desserts"]);
  // The drop didn't also open the category it ended on.
  await expect(page).toHaveURL(/\/$/);

  // Onto one puts it inside (and opens it, to show where it went).
  await dragCategory(page, "Christmas", "Desserts", "middle");
  await page.mouse.up();
  await expect(panelCategories(page)).toHaveText([
    "Bars",
    "Entrees",
    "Desserts",
    "Cakes",
    "Christmas",
  ]);

  // Never into itself or its own subcategories: the cursor says no, and nothing moves.
  await dragCategory(page, "Desserts", "Cakes", "middle");
  await expect(page.locator("html")).toHaveAttribute("data-category-drag", "refused");
  await page.mouse.up();
  // Escape puts it back down where it was.
  await dragCategory(page, "Bars", "Cakes", "top");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(panelCategories(page)).toHaveText([
    "Bars",
    "Entrees",
    "Desserts",
    "Cakes",
    "Christmas",
  ]);

  // A move is taken back by dragging it back (there's no Undo after a drag since U18).
  await expect(library(page).getByRole("button", { name: "Undo" })).toHaveCount(0);
  await dragCategory(page, "Christmas", "Desserts", "top");
  await page.mouse.up();
  await expect(panelCategories(page)).toHaveText([
    "Bars",
    "Entrees",
    "Christmas",
    "Desserts",
    "Cakes",
  ]);
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // The same order on the Categories page, kept in the account; Move up and down there.
  await page.goto("/categories");
  await expect(treeRows(page)).toHaveText([
    /^Bars/,
    /^Entrees/,
    /^Christmas/,
    /^Desserts/,
    /^Cakes/,
  ]);
  await expect(page.getByRole("button", { name: "Move up: Bars" })).toBeDisabled();
  await page.getByRole("button", { name: "Move down: Bars" }).focus();
  await page.keyboard.press("Enter");
  await expect(undoStatus(page)).toHaveText("Moved Bars down.");
  await expect(treeRows(page)).toHaveText([
    /^Entrees/,
    /^Bars/,
    /^Christmas/,
    /^Desserts/,
    /^Cakes/,
  ]);
  await expect(page.getByRole("button", { name: "Move down: Bars" })).toBeFocused();
  await noAccessibilityProblems(page);
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.reload();
  await expect(panelCategories(page)).toHaveText([
    "Entrees",
    "Bars",
    "Christmas",
    "Desserts",
    "Cakes",
  ]);
});
