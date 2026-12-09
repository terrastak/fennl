import { expect, test } from "@playwright/test";
import { addRecipe, recipeCard, syncStatus } from "./recipes";
import { signInAdmin, signUpConfirmed, testSetup, useFreshAddress } from "./support";

// Backups (H3, owner's choices 2026-12-09, mockups "Fennl: Backups"): on an account's page,
// Restore from a backup lists the copies, compares the chosen one with now, and restores it one
// of two ways; replacing asks first, with a reason for the log.
test.use({ storageState: { cookies: [], origins: [] } });
test.skip(({ isMobile }) => isMobile, "The admin console is checked on a computer");

test("Restore from a backup: compare with now, then replace the account with the copy", async ({
  page,
  context,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(90_000);
  // June's recipes, a copy of them, then one more recipe.
  const june = await browser.newContext({
    baseURL: baseURL!,
    storageState: { cookies: [], origins: [] },
  });
  await useFreshAddress(june);
  const name = `June Lee ${Date.now().toString(36)}`;
  const email = await signUpConfirmed(june, baseURL!, name);
  const app = await june.newPage();
  await app.goto("/");
  await addRecipe(app, "Banana Bread");
  await expect(syncStatus(app)).toHaveText("Saved to cloud");
  await testSetup(june.request, { kind: "backup", email });
  await addRecipe(app, "Pho");

  await signInAdmin(page, context, testInfo, "backups");
  await page.getByLabel("Email or name").fill(email);
  await page.getByRole("button", { name: "Find" }).click();
  await page.getByRole("list", { name: "Matching accounts" }).getByRole("button", { name }).click();
  await page
    .getByRole("region", { name: "Everything you can do" })
    .getByRole("button", { name: /^Restore from a backup…/ })
    .click();
  const tool = page.getByRole("region", { name: "Restore from a backup" });
  await expect(tool.getByRole("button", { name: "Last night" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(tool).toContainText("1 recipe added since then");
  // Bring back only what's missing is chosen to start with; this time, replace.
  await expect(tool.getByLabel(/^Bring back only what’s missing/)).toBeChecked();
  await tool.getByLabel(/^Replace the account with the copy/).check();
  await expect(tool).toContainText("The recipe added since goes to Trash, where it stays 30 days.");
  await tool.getByRole("button", { name: /^Restore…/ }).click();

  const ask = page.getByRole("dialog", {
    name: /^Replace June’s recipes with last night’s copy\?$/,
  });
  await expect(ask).toContainText(
    "The one added since, Pho, goes to Trash, where it stays 30 days.",
  );
  const replace = ask.getByRole("button", { name: "Replace with the copy" });
  await expect(replace).toBeDisabled();
  await ask.getByLabel("Why (kept in the admin log)").fill("June asked for last night's recipes");
  await replace.click();
  await expect(ask).toBeHidden();
  await expect(tool.getByRole("status")).toContainText("1 recipe moved to Trash");
  await expect(tool).toContainText("Nothing differs: the account is as it was then.");

  // June's recipe box no longer has Pho.
  await app.reload();
  await expect(recipeCard(app, "Banana Bread")).toBeVisible();
  await expect(recipeCard(app, "Pho")).toHaveCount(0);
  await june.close();
});
