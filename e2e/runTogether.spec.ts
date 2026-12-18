import { expect, test } from "@playwright/test";
import { gzipSync, strToU8, zipSync } from "fflate";
import { syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// Ingredient lines run together (U65, owner's choices 2026-12-18): an import splits the clear
// ones and says so; a run-together line already in a recipe gets Fennl's suggestion, one tap,
// with Undo.

/** A Paprika export with one recipe whose line break was lost. */
function library(): Buffer {
  const recipe = {
    uid: "RUN-TOGETHER-1",
    hash: "RUN-TOGETHER-HASH-1",
    name: "Thumbprints",
    ingredients: "2 cups flour\n1 teaspoon kosher salt 2 large egg yolks",
    directions: "Mix.\nBake.",
  };
  return Buffer.from(
    zipSync({ "Thumbprints.paprikarecipe": gzipSync(strToU8(JSON.stringify(recipe))) }),
  );
}

const ingredients = (page: import("@playwright/test").Page) =>
  page.getByRole("region", { name: "Ingredients" }).locator("li");

test("U65: an import splits a run-together line; one left in a recipe is split with a tap", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.locator("[data-import-choose]").setInputFiles({
    name: "Library.paprikarecipes",
    mimeType: "application/zip",
    buffer: library(),
  });
  const bar = page.locator("[data-held-notices]");
  await expect(bar).toContainText(
    "Split 1 ingredient line that ran two or more ingredients together, in “Thumbprints”.",
  );
  await page.goto("/");
  await page.getByRole("link", { name: /Thumbprints/ }).click();
  await expect(ingredients(page)).toHaveText([
    "2 cups flour",
    "1 teaspoon kosher salt",
    "2 large egg yolks",
  ]);

  // Typed back onto one line in the editor: the recipe page suggests splitting it.
  await page.getByRole("link", { name: "Edit" }).first().click();
  const box = page.getByRole("textbox", { name: "Ingredients" });
  await box.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("1 teaspoon kosher salt 2 large egg yolks");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(ingredients(page).first()).toContainText(
    "this looks like two ingredients on one line",
  );
  await ingredients(page).getByRole("button", { name: "Split it" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Split into separate lines." }),
  ).toBeVisible();
  await expect(ingredients(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(ingredients(page)).toHaveCount(1);
  await expect(ingredients(page).first()).toContainText("Split it");
});
