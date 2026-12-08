import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { gunzipSync, gzipSync, strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { premium, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// U34 (owner's choices 2026-12-01): the recipe list draws more recipes by itself as its end
// comes near (no "Show more"), comes back to the same place with Back, and fetches covers before
// they're opened, so a recipe's photo shows the moment its page opens.

const SAMPLE = "import-quality/test_paprika/owner-library-sample.paprikarecipes";

/** The sample's recipes and covers, made into `count` different recipes, each its own photo. */
function library(count: number): Buffer {
  const entries = Object.entries(unzipSync(new Uint8Array(readFileSync(SAMPLE))));
  const out: Record<string, Uint8Array> = {};
  for (let i = 0; i < count; i++) {
    const [name, bytes] = entries[i % entries.length]!;
    const recipe = JSON.parse(strFromU8(gunzipSync(bytes))) as Record<string, unknown>;
    const photo = Buffer.from(String(recipe.photo_data), "base64");
    photo[photo.length - 3] = i % 251;
    photo[photo.length - 4] = Math.floor(i / 251);
    out[`${i}-${name}`] = gzipSync(
      strToU8(
        JSON.stringify({
          ...recipe,
          uid: `ENDLESS-${i}`,
          hash: `ENDLESS-HASH-${i}`,
          name: `Recipe ${String(i + 1).padStart(3, "0")}`,
          photo_data: photo.toString("base64"),
          photo_hash: `ENDLESS-PHOTO-${i}`,
        }),
      ),
    );
  }
  return Buffer.from(zipSync(out, { level: 0 }));
}

const cards = (page: Page) => page.locator("#recipe-results li[data-recipe-id]");

/** How many full photos this device holds, and how many of those were fetched ahead. */
const held = (page: Page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("fennl:photo-index:"));
    const index = JSON.parse(key ? (localStorage.getItem(key) ?? "{}") : "{}") as Record<
      string,
      { pre?: boolean }
    >;
    const entries = Object.values(index);
    return { all: entries.length, ahead: entries.filter((e) => e.pre).length };
  });

test("U34: the list grows as it's scrolled, keeps its place, and covers are here before they're opened", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(240_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  const section = page.getByRole("region", { name: "From Paprika" }).first(); // the newest row (U55)
  await page.locator("[data-import-choose]").setInputFiles({
    name: "Library.paprikarecipes",
    mimeType: "application/zip",
    buffer: library(150),
  });
  await section.getByRole("button", { name: "Import 150 recipes" }).click();
  const bar = page.locator("[data-held-notices]");
  await expect(bar).toContainText("Imported 150 new recipes.", { timeout: 120_000 });
  await bar.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "All recipes" }).first().click();
  await expect(page.getByRole("heading", { level: 2, name: "150 recipes" })).toBeAttached();

  // 100 drawn to start with, and no button for more.
  await expect(cards(page)).toHaveCount(100);
  await expect(page.getByRole("button", { name: /^Show \d+ more$/ })).toHaveCount(0);

  // Scrolling down draws the rest; what was on screen stays where it was.
  const firstTop = () =>
    cards(page)
      .first()
      .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const before = await firstTop();
  for (let i = 0; i < 6 && (await cards(page).count()) < 150; i++) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
  }
  await expect(cards(page)).toHaveCount(150);
  expect(await firstTop()).toBe(before);

  // The covers are fetched in the background, every one on a computer (well within the budget).
  await expect.poll(async () => (await held(page)).ahead, { timeout: 60_000 }).toBe(150);

  // Open one far down, then Back: the same place, with the same recipes drawn.
  const far = page.getByRole("link", { name: /Recipe 140/ });
  await far.scrollIntoViewIfNeeded();
  const fullPhotos: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/images\/[0-9a-f]{64}$/.test(new URL(request.url()).pathname)) {
      fullPhotos.push(request.url());
    }
  });
  await far.click();
  await expect(page.getByRole("heading", { level: 1, name: "Recipe 140" })).toBeVisible();
  // Its cover was here already: shown at once, with nothing downloaded.
  await expect(page.locator("[aria-label='Photos'] img:not([data-photo-quick])")).toBeVisible();
  expect(fullPhotos).toEqual([]);

  await page.goBack();
  await expect(cards(page)).toHaveCount(150);
  await expect(page.getByRole("link", { name: /Recipe 140/ })).toBeInViewport();
});
