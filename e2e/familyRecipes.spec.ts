import { expect, test } from "@playwright/test";
import { makeFamily } from "./family";
import {
  addRecipe,
  barMenu,
  chooseInBar,
  editorStatus,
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

test("Everyone equal: edit someone else's recipe, Trash and put back, duplicates across people", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const { other, sarah } = await makeFamily(context, browser, baseURL!);
  await sarah.goto("/");
  await sarah.getByRole("button", { name: /sample recipes to try/ }).click();
  await expect(recipeCard(sarah, "Lemon Olive Oil Cake")).toBeVisible();
  await addRecipe(sarah, "Weeknight Chili");
  await expect(syncStatus(sarah)).toHaveText("Saved to cloud");

  await page.goto("/");
  await expect(recipeCard(page, "Buttermilk Pancakes")).toBeVisible({ timeout: 20_000 });
  // Brian's own copy (the list then shows the two).
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Weeknight Chili");
  await expect(editorStatus(page)).toHaveText(/^Draft saved/);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Weeknight Chili" })).toBeVisible();
  await page.getByRole("link", { name: "← All recipes" }).click();

  // Brian changes Sarah's recipe: it stays hers, with his change.
  await recipeCard(page, "Buttermilk Pancakes").getByRole("link").click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Fluffy Buttermilk Pancakes");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Fluffy Buttermilk Pancakes" }),
  ).toBeVisible();
  await expect(page.getByText("Added by Sarah")).toBeVisible();

  // And moves another of hers to Trash.
  await page.getByRole("link", { name: "← All recipes" }).click();
  await recipeCard(page, "Lemon Olive Oil Cake").getByRole("link").click();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await expect(page.getByRole("status").filter({ hasText: "to Trash." })).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // Sarah sees both, and puts the cake back from Trash.
  await sarah.reload();
  await expect(recipeCard(sarah, "Fluffy Buttermilk Pancakes")).toBeVisible({ timeout: 20_000 });
  await expect(recipeCard(sarah, "Lemon Olive Oil Cake")).toHaveCount(0);
  await sarah.goto("/trash");
  const trash = sarah.getByRole("list", { name: "Recipes in Trash" });
  await trash.getByRole("link", { name: "Lemon Olive Oil Cake" }).click();
  await sarah.getByRole("button", { name: "Put back" }).click();
  await expect(sarah.getByText("This recipe is in Trash.")).toHaveCount(0);
  await expect(syncStatus(sarah)).toHaveText("Saved to cloud");
  await page.goto("/");
  await expect(recipeCard(page, "Lemon Olive Oil Cake")).toBeVisible({ timeout: 20_000 });

  // The two Weeknight Chilis, one each, are a possible duplicate.
  await page.goto("/duplicates");
  await page.getByRole("button", { name: "Find duplicates" }).click();
  await expect(page.getByRole("heading", { name: /possible duplicates?$/ })).toHaveText(
    "1 possible duplicate",
  );
  await expect(page.getByText("Weeknight Chili").first()).toBeVisible();
  await other.close();
});
