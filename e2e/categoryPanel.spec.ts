import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// Editing categories in the left panel on a laptop (U47, owner's choices 2026-12-07): + Add puts
// a name box where the new category will go (A to Z, or the top of a list that isn't); a slow
// second click on the picked category, F2 or Rename renames it in place; the right-click menu's
// Delete… asks first, floating over the list, and Undo then shows in place of the heading.

test.skip(({ isMobile }) => isMobile, "The left panel is a larger screen's.");

const panel = (page: Page) => page.getByRole("navigation", { name: "Recipe box" });
const category = (page: Page, name: string) =>
  panel(page).getByRole("link", { name: new RegExp(`^${name} ?,`) });
/** The categories' names, top to bottom, with the name box as "[box]". */
const shown = (page: Page) =>
  panel(page)
    .locator("[data-cat-key], li:has(> div input)")
    .evaluateAll((rows) =>
      rows
        .filter((row) => !row.matches("[data-cat-key] *"))
        .map((row) =>
          row.querySelector("input")
            ? "[box]"
            : (row.querySelector("a span")?.textContent ?? "").trim(),
        ),
    );

async function noAccessibilityProblems(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

async function setUp(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: /sample recipes to try/ }).click();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await expect(category(page, "Mexican")).toBeVisible();
}

test.beforeEach(async ({ context, baseURL }) => {
  await useOwnAccount(context, baseURL!);
});

test("+ Add puts the name box where the category will go, A to Z", async ({ page }) => {
  await setUp(page);
  await expect(panel(page).getByRole("link", { name: "Edit categories" })).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Add category", exact: true }).click();
  const box = panel(page).getByRole("textbox", { name: "New category" });
  await expect(box).toBeFocused();
  // Empty, it waits at the top; typed, it moves to its A to Z place.
  expect((await shown(page))[0]).toBe("[box]");
  await box.fill("Lunch");
  const order = await shown(page);
  expect(order.indexOf("[box]")).toBe(order.indexOf("Mexican") - 1);

  // A name already there is refused, with a note under the box.
  await box.fill("soups");
  await expect(panel(page).getByText("There’s already a Soups here.")).toBeVisible();
  await noAccessibilityProblems(page);
  await box.press("Enter");
  await expect(box).toBeVisible();

  await box.fill("Lunch");
  await box.press("Enter");
  await expect(category(page, "Lunch")).toBeFocused();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  const after = await shown(page);
  expect(after.indexOf("Lunch")).toBe(after.indexOf("Mexican") - 1);

  // Escape leaves it.
  await panel(page).getByRole("button", { name: "Add category", exact: true }).click();
  await panel(page).getByRole("textbox", { name: "New category" }).fill("Brunch");
  await page.keyboard.press("Escape");
  await expect(panel(page).getByRole("textbox")).toHaveCount(0);
  await expect(category(page, "Brunch")).toHaveCount(0);
});

test("A slow second click, or F2, renames the picked category in place", async ({ page }) => {
  await setUp(page);
  await category(page, "Mexican").click();
  await expect(page.getByRole("heading", { level: 1, name: "Mexican" })).toBeVisible();

  // A double click is not a slow second click.
  await category(page, "Mexican").dblclick();
  await page.waitForTimeout(800);
  await expect(panel(page).getByRole("textbox")).toHaveCount(0);

  await page.waitForTimeout(600);
  await category(page, "Mexican").click();
  const box = panel(page).getByRole("textbox", { name: "New name for Mexican" });
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("Mexican");
  await box.fill("Tex-Mex");
  await box.press("Enter");
  await expect(category(page, "Tex-Mex")).toBeFocused();
  // The list shown follows it.
  await expect(page.getByRole("heading", { level: 1, name: "Tex-Mex" })).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // F2 on a category; Escape leaves its name as it was.
  await category(page, "Soups").focus();
  await page.keyboard.press("F2");
  const soups = panel(page).getByRole("textbox", { name: "New name for Soups" });
  await soups.fill("Stews");
  await page.keyboard.press("Escape");
  await expect(category(page, "Soups")).toBeFocused();
  await expect(category(page, "Stews")).toHaveCount(0);
});

test("The right-click menu renames, adds inside and deletes, asking first", async ({ page }) => {
  await setUp(page);
  await category(page, "Breakfast").click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Breakfast" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Rename",
    "Add a category inside",
    "Delete…",
  ]);
  await menu.getByRole("menuitem", { name: "Add a category inside" }).click();
  const box = panel(page).getByRole("textbox", { name: "New category in Breakfast" });
  await box.fill("Weekend");
  await box.press("Enter");
  await expect(category(page, "Weekend")).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // Delete asks first, over the list: nothing under it moves.
  const mexican = category(page, "Mexican");
  const before = (await mexican.boundingBox())!.y;
  await category(page, "Soups").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  const question = page.getByRole("alertdialog", { name: "Delete Soups?" });
  await expect(question).toContainText(
    "1 recipe will no longer be filed there; the recipes themselves stay.",
  );
  await expect(question.getByRole("button", { name: "Delete" })).toBeFocused();
  await noAccessibilityProblems(page);
  expect((await mexican.boundingBox())!.y).toBe(before);
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toHaveCount(0);
  await expect(category(page, "Soups")).toBeFocused();

  await category(page, "Soups").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await page.keyboard.press("Enter");
  await expect(category(page, "Soups")).toHaveCount(0);
  const status = panel(page).getByRole("status");
  await expect(status).toContainText("Deleted Soups.");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await status.getByRole("button", { name: "Undo" }).click();
  await expect(category(page, "Soups")).toBeVisible();
  await expect(panel(page).getByRole("heading", { name: "Categories" })).toBeVisible();

  // Rename from the menu.
  await category(page, "Weekend").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await expect(panel(page).getByRole("textbox", { name: "New name for Weekend" })).toBeFocused();
});
