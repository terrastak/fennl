import { expect, test } from "@playwright/test";
import { premium, recipeCard, syncStatus } from "./recipes";
import { bigger, FAJITAS_TITLE as TITLE, oneRecipe } from "./sharperPhotoFiles";
import { useOwnAccount } from "./support";

// U44 (owner's choices 2026-12-05): a recipe imported from Paprika comes with Paprika's small copy
// of its photo; afterwards, quietly, Fennl puts the recipe's original photo from the web in its
// place, when it's the same picture and bigger. The browser tests never reach real websites
// (SHARPER_PHOTOS_FETCH=off), so the server's answer is stood in for here.

test("U44: Paprika's small photo is replaced by the sharp one, with nothing on the list moving", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  const { file, photo } = oneRecipe("https://photos.example.com/fajitas.jpg");
  const sharp = await bigger(page, photo);

  // The server's answer, held until the list is on screen.
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/sharper-photos/*/photo", async (route) => {
    await gate;
    await route.fulfill({
      status: 200,
      contentType: "image/jpeg",
      headers: { "x-fennl-found": "photo", "cache-control": "no-store" },
      body: sharp,
    });
  });

  const section = page.getByRole("region", { name: "From Paprika" }).first(); // the newest row (U55)
  await page.locator("[data-import-choose]").setInputFiles({
    name: "My Recipes.paprikarecipes",
    mimeType: "application/zip",
    buffer: file,
  });
  // After the import, the app tells the server which recipes have Paprika's small photo.
  const noted = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/sharper-photos") && response.request().method() === "POST",
    { timeout: 60_000 },
  );
  await section.getByRole("button", { name: "Import 1 recipe" }).click();
  await expect(section.getByRole("status").last()).toContainText("Imported 1 new recipe.", {
    timeout: 60_000,
  });
  expect(await (await noted).json()).toEqual({ noted: 1 });

  // The list, with Paprika's photo on the card.
  await page.goto("/");
  const cover = recipeCard(page, TITLE).locator("img").first();
  await expect(cover).toHaveJSProperty("complete", true);
  await expect
    .poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  const before = await cover.getAttribute("src");
  const box = await recipeCard(page, TITLE).boundingBox();
  // The browser's own measure of things moving, leaving out the frame's status, which changes
  // width as it changes ("Saving…", "Saved to cloud") and the notices held at the window's bottom.
  await page.evaluate(() => {
    const w = window as unknown as { shifts: string[] };
    w.shifts = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        sources?: { node?: Node | null }[];
      }[]) {
        for (const source of entry.sources ?? []) {
          const node = source.node;
          const element = node instanceof Element ? node : (node?.parentElement ?? null);
          if (element?.closest("[data-held-notices], [data-sync-status]")) continue;
          w.shifts.push((element?.outerHTML ?? "?").slice(0, 120));
        }
      }
    }).observe({ type: "layout-shift" });
  });

  const done = page.waitForRequest(
    (request) =>
      /\/api\/sharper-photos\/[^/]+\/done$/.test(request.url()) &&
      request.postDataJSON()?.result === "replaced",
    { timeout: 60_000 },
  );
  release();
  await done;

  // The card shows the new photo in the same place.
  await expect(cover).not.toHaveAttribute("src", before ?? "", { timeout: 30_000 });
  await expect
    .poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  expect(await recipeCard(page, TITLE).boundingBox()).toEqual(box);
  expect(await page.evaluate(() => (window as unknown as { shifts: string[] }).shifts)).toEqual([]);

  // On the recipe page, the cover is the sharp photo.
  await recipeCard(page, TITLE).getByRole("link").first().click();
  const pageCover = page
    .getByRole("button", { name: `Open the photo of ${TITLE} full screen` })
    .locator("img")
    .first();
  await expect
    .poll(() => pageCover.evaluate((img: HTMLImageElement) => img.naturalWidth), {
      timeout: 30_000,
    })
    .toBeGreaterThan(900);
});

test("U44: Settings › Recipes has the switch, on to start with, and it stays off once turned off", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/settings/recipes");
  const sharper = page.getByLabel("Sharper photos");
  await expect(sharper).toBeChecked();
  await sharper.click();
  await expect(sharper).not.toBeChecked();
  await page.reload();
  await expect(page.getByLabel("Sharper photos")).not.toBeChecked();
});
