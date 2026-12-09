import { expect, test } from "@playwright/test";
import { makeFamily } from "./family";
import {
  addRecipe,
  barMenu,
  chooseInBar,
  filterBar,
  library,
  openBarMenu,
  recipeCard,
  syncStatus,
} from "./recipes";

// A family's recipe box (G1 parts 2 and 3, owner's choices 2026-12-09): everyone's recipes as
// one, "Added by" on a recipe, the Added by filter (Everyone, Mine, each person by name, which
// can be a quick search) and the list's Added by column.

test.skip(({ isMobile }) => isMobile, "The filter bar and columns are a computer's.");

test("Added by: on the recipe, as a filter and a quick search, and as a column", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const { other, sarah } = await makeFamily(context, browser, baseURL!);
  await sarah.goto("/");
  await addRecipe(sarah, "Sarah's Squash Soup");
  await expect(syncStatus(sarah)).toHaveText("Saved to cloud");
  await page.goto("/");
  await addRecipe(page, "Brian's Banana Bread");
  await expect(recipeCard(page, "Sarah's Squash Soup")).toBeVisible({ timeout: 20_000 });

  // The recipe says who added it.
  await recipeCard(page, "Sarah's Squash Soup").click();
  await expect(page.getByText("Added by Sarah")).toBeVisible();
  await page.getByRole("link", { name: "← All recipes" }).click();

  // Mine, then Sarah's.
  await chooseInBar(page, "by", "Mine");
  await expect(recipeCard(page, "Brian's Banana Bread")).toBeVisible();
  await expect(recipeCard(page, "Sarah's Squash Soup")).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]by=me/);
  const menu = await openBarMenu(page, "by");
  await menu.getByRole("menuitemradio", { name: "Sarah", exact: true }).click();
  await expect(barMenu(page)).toHaveCount(0);
  await expect(recipeCard(page, "Sarah's Squash Soup")).toBeVisible();
  await expect(recipeCard(page, "Brian's Banana Bread")).toHaveCount(0);
  // The chip says it (the count line says only the count while the chips are out).
  await expect(filterBar(page)).toContainText("Added by Sarah");

  // As a quick search in the left panel.
  await openBarMenu(page, "by");
  await barMenu(page)
    .getByRole("button", { name: "Add to quick searches: Added by Sarah" })
    .click();
  await expect(library(page).getByText("Added by Sarah")).toBeVisible();
  await page.keyboard.press("Escape");

  // The list's Added by column.
  await page.goto("/");
  const saved = await context.request.put("/api/account/list-columns", {
    headers: { origin: baseURL! },
    data: { columns: { columns: ["time", "by"], categories: true } },
  });
  expect(saved.ok()).toBe(true);
  await page.reload();
  await page
    .getByRole("group", { name: "Show recipes as" })
    .getByRole("button", { name: "List" })
    .click();
  const rows = page.locator("ul[data-view='list'] > li[data-recipe-id]");
  await expect(
    rows.filter({ hasText: "Sarah's Squash Soup" }).locator("[data-col='by']"),
  ).toHaveText("By Sarah");
  await expect(
    rows.filter({ hasText: "Brian's Banana Bread" }).locator("[data-col='by']"),
  ).toHaveText("By you");
  await other.close();
});
