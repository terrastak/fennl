import { expect, test, type Page } from "@playwright/test";
import { addRecipe, premium, recipeCard, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// Phase C4b: the app's own files are kept on the device, so Fennl opens with no connection.

const status = syncStatus;
const recipe = recipeCard;

/** Waits until this build's files are kept on the device. */
async function filesKept(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
}

test("Premium: opens with no connection, and changes made then sync later", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/");
  await addRecipe(page, "Pozole verde");
  await expect(status(page)).toHaveText("Saved to cloud");
  await filesKept(page);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "All recipes" })).toBeVisible();
  await expect(recipe(page, "Pozole verde")).toBeVisible();
  await expect(status(page)).toHaveText("Offline");

  // Another page, opened offline too.
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await page.goto("/");

  await addRecipe(page, "Elote");
  await expect(status(page)).toHaveText("Offline · 1 change waiting");

  await context.setOffline(false);
  await expect(status(page)).toHaveText("Saved to cloud", { timeout: 15_000 });
  await page.reload();
  await expect(recipe(page, "Elote")).toBeVisible();
  // Nothing left waiting after a reload (the frame's status; the card never says, owner's
  // request 2026-11-30).
  await expect(status(page)).toHaveText("Saved to cloud");
});

test("Free: opens with no connection to read, with editing paused", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await addRecipe(page, "Capirotada");
  await expect(status(page)).toHaveText("Saved to cloud");
  await filesKept(page);

  await context.setOffline(true);
  await page.reload();
  await expect(recipe(page, "Capirotada")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Editing is paused");
  await expect(page.getByRole("button", { name: "Add recipe" })).toBeDisabled();

  await context.setOffline(false);
  await expect(status(page)).toHaveText("Saved to cloud", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Add recipe" })).toBeEnabled();
});

test("A weak signal: Fennl opens from its kept page instead of waiting", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await addRecipe(page, "Sopa de lima");
  await filesKept(page);

  // Pages answer only after 8 seconds (a connection that's there but barely works), including
  // the kept files' worker asking for the page; files and the API are left alone.
  await context.route(
    (url) =>
      url.origin === new URL(baseURL!).origin &&
      !url.pathname.startsWith("/api/") &&
      !/\.[a-z0-9]+$/i.test(url.pathname),
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 8_000));
      await route.fallback().catch(() => undefined);
    },
  );
  const started = Date.now();
  await page.reload({ waitUntil: "commit" });
  await expect(recipe(page, "Sopa de lima")).toBeVisible({ timeout: 6_000 });
  expect(Date.now() - started).toBeLessThan(6_000);
});
