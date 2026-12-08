import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { gunzipSync, gzipSync, strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// The left panel on a laptop (owner's choices 2026-12-06): All recipes, Drafts and the quick
// searches stay put, a thin line under them; below it the categories' heading stays too, and only
// their rows scroll; Import and the links under it stay put as before.

test.skip(({ isMobile }) => isMobile, "The left panel is a larger screen's.");

const SAMPLE = "import-quality/test_paprika/owner-library-sample.paprikarecipes";
const CATEGORIES = [
  "Appetizers",
  "Baking",
  "Beans",
  "Beverages",
  "Bread",
  "Breakfast",
  "Cakes",
  "Candy",
  "Casseroles",
  "Chicken",
  "Cookies",
  "Desserts",
  "Dinner",
  "Fish",
  "Grilling",
  "Holiday",
  "Indian",
  "Italian",
  "Lunch",
  "Mexican",
  "Pasta",
  "Pies",
  "Pork",
  "Salads",
  "Sauces",
];

function library(): Buffer {
  const entries = Object.entries(unzipSync(new Uint8Array(readFileSync(SAMPLE))));
  const out: Record<string, Uint8Array> = {};
  CATEGORIES.forEach((category, i) => {
    const [name, bytes] = entries[i % entries.length]!;
    const recipe = JSON.parse(strFromU8(gunzipSync(bytes))) as Record<string, unknown>;
    out[`${i}-${name}`] = gzipSync(
      strToU8(
        JSON.stringify({
          ...recipe,
          uid: `SIDE-${i}`,
          hash: `SIDE-HASH-${i}`,
          name: `Recipe ${i + 1}`,
          categories: [category],
          photo_data: null,
          photo: "",
          photo_hash: null,
          photos: [],
        }),
      ),
    );
  });
  return Buffer.from(zipSync(out, { level: 0 }));
}

async function importLibrary(page: Page) {
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  const section = page.getByRole("region", { name: "From Paprika" }).first(); // the newest row (U55)
  await page.locator("[data-import-choose]").setInputFiles({
    name: "Library.paprikarecipes",
    mimeType: "application/zip",
    buffer: library(),
  });
  await section.getByRole("button", { name: `Import ${CATEGORIES.length} recipes` }).click();
  const bar = page.locator("[data-held-notices]");
  await expect(bar).toContainText(`Imported ${CATEGORIES.length} new recipes.`, {
    timeout: 60_000,
  });
  await bar.getByRole("button", { name: "Close" }).click();
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud", { timeout: 30_000 });
}

test("Only the categories' rows scroll; the rest of the left panel stays put", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await useOwnAccount(context, baseURL!);
  await page.setViewportSize({ width: 1280, height: 800 });
  await importLibrary(page);
  const box = page.getByRole("navigation", { name: "Recipe box" });
  await expect(box.getByRole("link", { name: /^Sauces/ })).toHaveCount(1);
  const top = (locator: ReturnType<Page["locator"]>) =>
    locator.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const still = {
    all: box.getByRole("link", { name: /^All recipes/ }),
    quick: box.getByRole("heading", { name: "Quick searches" }),
    categories: box.getByRole("heading", { name: "Categories" }),
    importLink: page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Import" }),
  };
  const before = Object.fromEntries(
    await Promise.all(Object.entries(still).map(async ([k, l]) => [k, await top(l)] as const)),
  );
  const first = box.getByRole("link", { name: /^Appetizers/ });
  const firstTop = await top(first);

  // The categories' rows scroll (the last one comes into view)...
  await box.getByRole("link", { name: /^Sauces/ }).scrollIntoViewIfNeeded();
  await expect.poll(() => top(first)).toBeLessThan(firstTop);
  await expect(box.getByRole("link", { name: /^Sauces/ })).toBeInViewport();
  // ...and nothing else in the panel moved, the page neither.
  for (const [k, l] of Object.entries(still)) expect(await top(l), k).toBe(before[k]);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
