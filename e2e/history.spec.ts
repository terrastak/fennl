import { expect, test } from "@playwright/test";
import { addRecipe, premium, recipeCard, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// Version history (G2, owner's choices 2026-12-09, mockups "Fennl: Version history"): History
// beside Edit and Print opens the panel; each row is a version, named by when and who; picking
// one shows it compared with now; Restore this version is a change like any other, so the version
// it replaced is listed too, Now says it was restored, and Undo takes it back.

test.skip(({ isMobile }) => isMobile, "The panel beside the recipe is a computer's.");

test("History: see an earlier version, restore it, and undo", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(90_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/");
  await addRecipe(page, "Chili");
  await recipeCard(page, "Chili").getByRole("link").click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Dave's Chili");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Dave's Chili");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // History, beside Edit and Print, lit while its panel is open.
  const button = page.getByRole("button", { name: "History", exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  const panel = page.getByRole("complementary", { name: "History" });
  const rows = panel.getByRole("list", { name: "Versions" });
  await expect(rows.getByRole("listitem")).toHaveCount(2);
  await expect(rows.getByRole("listitem").first()).toHaveText("Now");
  const added = rows.getByRole("listitem").filter({ hasText: "You added it" });
  await added.getByRole("button").click();

  // The version in place of the recipe, compared with now.
  await expect(heading).toHaveText("Dave's Chili, as it was today");
  await expect(page.getByText("What’s different")).toBeVisible();
  await expect(page.getByText(/^Your version from today at /)).toBeVisible();
  await page.getByRole("button", { name: "Restore this version" }).click();
  await expect(heading).toHaveText("Chili");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // Now says it was restored, and the version it replaced is just below.
  const now = rows.getByRole("listitem").first();
  await expect(now).toContainText(/The version from .+, restored today/, { timeout: 15_000 });
  await expect(rows.getByRole("listitem").nth(1)).toContainText("You changed the title");
  await now.getByRole("button", { name: "Undo" }).click();
  await expect(heading).toHaveText("Dave's Chili");

  // Closed again from its button.
  await button.click();
  await expect(panel).toHaveCount(0);
});
