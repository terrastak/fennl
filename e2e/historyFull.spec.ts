import { expect, test, type Page } from "@playwright/test";
import { addRecipe, premium, recipeCard, syncStatus } from "./recipes";
import { testSetup, useOwnAccount } from "./support";

// Version history near its limit (U66, owner's words 2026-12-18): the save that first lets a
// recipe's oldest version go brings up a card saying its history is full, once, and History then
// says older versions are no longer kept. The plan's limit is set low here, as the admin console
// would for one account.

test.skip(({ isMobile }) => isMobile, "History's panel is a computer's.");

async function retitle(page: Page, title: string) {
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
}

test("A recipe's history filling up: the card once, then History's line", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(60_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  const res = await context.request.get("/api/household", { headers: { origin: baseURL! } });
  const { id } = (await res.json()) as { id: string };
  await testSetup(context.request, {
    kind: "limitOverride",
    householdId: id,
    key: "history_versions_kept",
    value: 1,
  });
  await page.goto("/");
  await addRecipe(page, "Stew");
  await recipeCard(page, "Stew").getByRole("link").click();

  const card = page.locator("[data-history-full]");
  await retitle(page, "Stew 2");
  await expect(card).toHaveCount(0);
  // The second change is the first to let the oldest version go.
  await retitle(page, "Stew 3");
  await expect(card.getByRole("heading")).toHaveText("This recipe’s history is full");
  await expect(card).toContainText(
    "Additional changes to this recipe will delete its oldest version in order to save the newest one.",
  );
  await expect(card).toContainText("If you need more, email support@fennl.app and we’ll help.");
  await expect(card.getByRole("link", { name: "Email support" })).toHaveAttribute(
    "href",
    `mailto:support@fennl.app?subject=${encodeURIComponent("More history for “Stew 3”")}`,
  );
  await card.getByRole("button", { name: "Got it" }).click();
  await expect(card).toHaveCount(0);

  // Not again for this recipe.
  await retitle(page, "Stew 4");
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.locator("[data-history-full-note]")).toHaveText(
    "Older versions of this recipe are no longer kept. If you need more, email support@fennl.app.",
  );
  // The oldest version left isn't the recipe as it was added.
  await expect(page.getByRole("list", { name: "Versions" })).toContainText("You changed it");
});
