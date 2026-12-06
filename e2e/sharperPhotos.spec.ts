import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { gunzipSync, gzipSync, strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { premium, recipeCard, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// U44 (owner's choices 2026-12-05): a recipe imported from Paprika comes with Paprika's small copy
// of its photo; afterwards, quietly, Fennl puts the recipe's original photo from the web in its
// place, when it's the same picture and bigger. The browser tests never reach real websites
// (SHARPER_PHOTOS_FETCH=off), so the server's answer is stood in for here.

const SAMPLE = "import-quality/test_paprika/owner-library-sample.paprikarecipes";
const FAJITAS = "Chicken Fajitas With Avocado Crema.paprikarecipe";
const TITLE = "Chicken Fajitas With Avocado Crema";

/** One recipe from the sample, its photo's address a made-up one. */
function oneRecipe(): { file: Buffer; photo: string } {
  const entries = unzipSync(new Uint8Array(readFileSync(SAMPLE)));
  const recipe = JSON.parse(strFromU8(gunzipSync(entries[FAJITAS]!))) as Record<string, unknown>;
  recipe.image_url = "https://photos.example.com/fajitas.jpg";
  const file = zipSync({ [FAJITAS]: gzipSync(strToU8(JSON.stringify(recipe))) }, { level: 0 });
  return { file: Buffer.from(file), photo: String(recipe.photo_data) };
}

/** The same picture four times as big, as the recipe's site would have it. */
async function bigger(page: Page, photo: string): Promise<Buffer> {
  const base64 = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const small = await createImageBitmap(new Blob([bytes]));
    const canvas = new OffscreenCanvas(small.width * 4, small.height * 4);
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(small, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
    const out = new Uint8Array(await blob.arrayBuffer());
    let text = "";
    for (const byte of out) text += String.fromCharCode(byte);
    return btoa(text);
  }, photo);
  return Buffer.from(base64, "base64");
}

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
  const { file, photo } = oneRecipe();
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

  const section = page.getByRole("region", { name: "From Paprika" });
  await section.locator('input[type="file"]').setInputFiles({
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
