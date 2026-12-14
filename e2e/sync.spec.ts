import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { addRecipe, premium, recipeCard, signInElsewhere, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// Phase C4: the browser's copy of the recipe box, kept in step with the account. Each "device"
// is a separate browser context: its own storage and its own sign-in.

const status = syncStatus;
const recipe = recipeCard;

test("Premium: a recipe added on one device appears on another, and edits come back", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const email = await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/");
  await expect(status(page)).toHaveText("Saved to cloud");
  await addRecipe(page, "Green chile stew");
  await expect(status(page)).toHaveText("Saved to cloud");

  const phone = await signInElsewhere(browser, baseURL!, email);
  await expect(recipe(phone, "Green chile stew")).toBeVisible();
  await phone.getByRole("link", { name: /Green chile stew/ }).click();
  await phone.getByRole("button", { name: "Not made yet" }).click();
  await phone.getByRole("button", { name: "I made it today" }).click();
  await expect(phone.getByRole("button", { name: "Last made today" })).toBeVisible();
  await expect(status(phone)).toHaveText("Saved to cloud");

  // The laptop fetches when it opens (and on focus, and every minute).
  await page.reload();
  await page.getByRole("link", { name: /Green chile stew/ }).click();
  await expect(page.getByText("Last made today")).toBeVisible();

  // Moved to Trash on the phone: gone from the laptop's list.
  await phone.getByRole("button", { name: "Move to Trash" }).click();
  await expect(phone.getByRole("heading", { level: 1, name: "All recipes" })).toBeVisible();
  await expect(status(phone)).toHaveText("Saved to cloud");
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Your recipe box is empty, for now" }),
  ).toBeVisible();

  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  await phone.context().close();
});

test("Premium: changes made offline wait, then sync when the connection is back", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const email = await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/");
  await expect(status(page)).toHaveText("Saved to cloud");

  await context.setOffline(true);
  await addRecipe(page, "Offline posole");
  // Kept on this device: the frame's status says it's waiting (the card says nothing about it,
  // owner's request 2026-11-30).
  await expect(recipe(page, "Offline posole")).toBeVisible();
  await expect(status(page)).toHaveText("Offline · 1 change waiting");
  await expect(recipe(page, "Offline posole")).not.toContainText(/synced/i);
  await addRecipe(page, "Offline tamales");
  await expect(status(page)).toHaveText("Offline · 2 changes waiting");

  await context.setOffline(false);
  await expect(status(page)).toHaveText("Saved to cloud", { timeout: 15_000 });
  // Nothing left waiting: a reload still says so, and the other device has both.
  await page.reload();
  await expect(recipe(page, "Offline posole")).toBeVisible();
  await expect(status(page)).toHaveText("Saved to cloud");

  const other = await signInElsewhere(browser, baseURL!, email);
  await expect(recipe(other, "Offline posole")).toBeVisible();
  await expect(recipe(other, "Offline tamales")).toBeVisible();
  await other.context().close();
});

test("Free: editing pauses while offline, with a notice", async ({ page, context, baseURL }) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await addRecipe(page, "Salsa macha");
  await expect(status(page)).toHaveText("Saved to cloud");

  await context.setOffline(true);
  await expect(page.getByRole("alert")).toContainText("Editing is paused");
  await expect(page.getByRole("button", { name: "Add recipe" })).toBeDisabled();

  await context.setOffline(false);
  await expect(status(page)).toHaveText("Saved to cloud", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Add recipe" })).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("A browser whose storage was wiped gets everything back", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await addRecipe(page, "Flan");
  await addRecipe(page, "Churros");
  await expect(status(page)).toHaveText("Saved to cloud");

  // Leave the app (so it lets go of its files), then clear this site's storage the way a
  // browser might: the local database and the device ID. The sign-in cookie stays.
  await page.goto("/api/health");
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      await root.removeEntry(name, { recursive: true });
    }
    localStorage.clear();
  });

  await page.goto("/");
  await expect(recipe(page, "Flan")).toBeVisible();
  await expect(recipe(page, "Churros")).toBeVisible();
  await expect(status(page)).toHaveText("Saved to cloud");
});

test("A first start shows the whole list at once, and opens a recipe not downloaded yet", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await addRecipe(page, "Flan");
  await addRecipe(page, "Churros");
  await expect(status(page)).toHaveText("Saved to cloud");
  await page.goto("/api/health");
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      await root.removeEntry(name, { recursive: true });
    }
    localStorage.clear();
  });

  // The quick list arrives a moment late, and the download waits until let go (2026-12-14).
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/sync/overview**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.route("**/api/sync/pull**", async (route) => {
    await released;
    await route.continue();
  });
  await page.goto("/");
  // Placeholders meanwhile, never "empty".
  await expect(
    page.getByRole("status").filter({ hasText: "Bringing your recipes" }),
  ).toBeAttached();
  await expect(recipe(page, "Flan")).toBeVisible();
  await expect(recipe(page, "Churros")).toBeVisible();
  await expect(page.getByRole("heading", { name: /recipe box is empty/ })).toHaveCount(0);
  // Opened before the download reached it: fetched on its own.
  await page.getByRole("link", { name: /Churros/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Churros" })).toBeVisible();

  release();
  await expect(status(page)).toHaveText("Saved to cloud");
  await page.getByRole("link", { name: "← All recipes" }).click();
  await expect(recipe(page, "Flan")).toBeVisible();
  await expect(recipe(page, "Churros")).toBeVisible();
});

test("Two tabs share one copy, and the second carries on when the first closes", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await expect(status(page)).toHaveText("Saved to cloud");

  const second = await context.newPage();
  await second.goto("/");
  await expect(status(second)).toHaveText("Saved to cloud");
  await addRecipe(second, "Arroz rojo");
  // The first tab hears about it without reloading.
  await expect(recipe(page, "Arroz rojo")).toBeVisible();

  await page.close();
  await addRecipe(second, "Frijoles");
  await expect(status(second)).toHaveText("Saved to cloud");
  await second.reload();
  await expect(recipe(second, "Frijoles")).toBeVisible();
  await expect(recipe(second, "Arroz rojo")).toBeVisible();
});
