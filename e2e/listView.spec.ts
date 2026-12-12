import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { gunzipSync, gzipSync, strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// U43 part 1 (owner's choices 2026-12-05): the recipe list as cards or a list, switched at the end
// of the list's bar and remembered on each device; a device that hasn't chosen uses the account's
// default for its size (Settings › Recipes: cards on larger screens, the list on phones to start
// with). In A to Z order the letters down the side (left on a computer, right on a phone) jump to
// each letter; accents and leading quotes don't count, and numbers come last under #.

const SAMPLE = "import-quality/test_paprika/owner-library-sample.paprikarecipes";

const TITLES = [
  "Apple Pie",
  "Apricot Bars",
  "Banana Bread",
  "“Best” Brownies",
  "Carrot Cake",
  "Chili",
  "Éclairs",
  "eggs Benedict",
  "Fudge",
  "Granola",
  "Hummus",
  "Lemon Bars",
  "Meatloaf",
  "Nachos",
  "'Nduja Pasta",
  "Oatmeal Cookies",
  "Pancakes",
  "Pho",
  "Risotto",
  "Shakshuka",
  "Tacos",
  "Waffles",
  "Zucchini Bread",
  "2 Egg Omelette",
  "10-Minute Salsa",
];

/** A Paprika file of these recipes, words only (the sample's recipes renamed). */
function library(): Buffer {
  const entries = Object.entries(unzipSync(new Uint8Array(readFileSync(SAMPLE))));
  const out: Record<string, Uint8Array> = {};
  TITLES.forEach((title, i) => {
    const [name, bytes] = entries[i % entries.length]!;
    const recipe = JSON.parse(strFromU8(gunzipSync(bytes))) as Record<string, unknown>;
    out[`${i}-${name}`] = gzipSync(
      strToU8(
        JSON.stringify({
          ...recipe,
          uid: `LIST-${i}`,
          hash: `LIST-HASH-${i}`,
          name: title,
          photo_data: null,
          photo: "",
          photo_hash: null,
          photos: [],
          rating: i % 6,
        }),
      ),
    );
  });
  return Buffer.from(zipSync(out, { level: 0 }));
}

/** Cards or list as a device that hasn't chosen (the shared test setup chooses cards). */
const forgetChoice = (page: Page) =>
  page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("fennl:list-view")) localStorage.removeItem(key);
    }
  });

async function importLibrary(page: Page) {
  await page.goto("/import");
  await forgetChoice(page);
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.locator("[data-import-choose]").setInputFiles({
    name: "Library.paprikarecipes",
    mimeType: "application/zip",
    buffer: library(),
  });
  const bar = page.locator("[data-held-notices]");
  await expect(bar).toContainText(`Imported ${TITLES.length} new recipes.`, { timeout: 60_000 });
  await bar.getByRole("button", { name: "Close" }).click();
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud", { timeout: 30_000 });
}

const results = (page: Page) => page.locator("#recipe-results");
const view = (page: Page) => results(page).locator("ul[data-view]");
const titles = (page: Page) =>
  results(page)
    .locator("li[data-recipe-id]")
    .evaluateAll((items) =>
      items.map((li) => li.querySelector("[id^='row-title-'], [id^='card-title-']")?.textContent),
    );
const letters = (page: Page) => page.getByRole("navigation", { name: "Jump to a letter" });

/** Where the recipe list's first recipe and the letters are, from the page's top. */
const topOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY));

test("Cards or a list, remembered on this device, with the account's default", async ({
  page,
  context,
  baseURL,
}, info) => {
  test.setTimeout(150_000);
  const phone = info.project.name === "phone";
  await useOwnAccount(context, baseURL!);
  await importLibrary(page);

  // A new account: cards on a larger screen, the list on a phone.
  await expect(view(page)).toHaveAttribute("data-view", phone ? "list" : "cards");
  const switcher = page.getByRole("group", { name: "Show recipes as" });
  await expect(switcher.getByRole("button", { name: phone ? "List" : "Cards" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // A to Z: accents and leading quotes don't count, numbers come last.
  await switcher.getByRole("button", { name: "List" }).click();
  await expect(view(page)).toHaveAttribute("data-view", "list");
  expect(await titles(page)).toEqual(TITLES);
  // Each row: the title, its categories under it, and on a larger screen the time, stars, the
  // source and the heart (U43 part 3). The title is the row's link.
  const first = results(page).locator("li[data-recipe-id]").first();
  if (!phone) {
    expect(
      await first
        .locator("[data-col]")
        .evaluateAll((cells) => cells.map((c) => c.getAttribute("data-col"))),
    ).toEqual(["time", "rating", "source", "favorite"]);
  }
  await expect(first.locator("a").first()).toHaveAttribute("href", /^\/recipes\//);
  const settled = await topOf(page, "#recipe-results li[data-recipe-id]");
  await page.waitForTimeout(500);
  expect(await topOf(page, "#recipe-results li[data-recipe-id]")).toBe(settled);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  // Remembered on this device.
  await page.reload();
  await expect(view(page)).toHaveAttribute("data-view", "list");
  await switcher.getByRole("button", { name: "Cards" }).click();
  await expect(view(page)).toHaveAttribute("data-view", "cards");

  // The account's default for this size, from Settings › Recipes, used where the device hasn't
  // chosen.
  await page.goto("/settings/recipes");
  const setting = page.getByRole(phone ? "group" : "radiogroup", {
    name: phone ? "Recipe list on phones" : "Recipe list on larger screens",
  });
  await setting.getByRole("radio", { name: "List" }).check();
  await expect(setting.getByRole("radio", { name: "List" })).toBeChecked();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await forgetChoice(page);
  await page.goto("/");
  await expect(view(page)).toHaveAttribute("data-view", "list");
});

test("The letters jump through an A to Z list, cards or list", async ({
  page,
  context,
  baseURL,
}, info) => {
  test.setTimeout(150_000);
  const phone = info.project.name === "phone";
  await useOwnAccount(context, baseURL!);
  await importLibrary(page);
  const rail = letters(page);
  await expect(rail).toBeVisible();
  // Left of the recipes on a computer, right of them on a phone.
  const railBox = (await rail.boundingBox())!;
  const listBox = (await results(page).locator("ul[data-view]").boundingBox())!;
  if (phone) expect(railBox.x).toBeGreaterThan(listBox.x + listBox.width - 4);
  else expect(railBox.x + railBox.width).toBeLessThan(listBox.x + 4);
  // Letters with no recipes do nothing; # (numbers) is last.
  await expect(rail.getByRole("button", { name: "Q" })).toBeDisabled();
  await expect(rail.getByRole("button", { name: "A", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );

  for (const kind of ["cards", "list"] as const) {
    if ((await view(page).getAttribute("data-view")) !== kind) {
      await page
        .getByRole("group", { name: "Show recipes as" })
        .getByRole("button", { name: kind === "cards" ? "Cards" : "List" })
        .click();
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    // N: Nachos first ('Nduja Pasta is filed under N too), at the top, the letter marked.
    await rail.getByRole("button", { name: "N", exact: true }).click();
    const nachos = results(page).locator("li[data-letter='N']");
    await expect(nachos).toContainText("Nachos");
    await expect(nachos.locator("a").first()).toBeFocused();
    await expect
      .poll(() => nachos.evaluate((el) => Math.round(el.getBoundingClientRect().top)))
      .toBeLessThan(phone ? 120 : 40);
    await expect(rail.getByRole("button", { name: "N", exact: true })).toHaveAttribute(
      "aria-current",
      "true",
    );
    // The letters stay in view as the list scrolls.
    await expect(rail.getByRole("button", { name: "Z" })).toBeInViewport();
    await rail.getByRole("button", { name: "Numbers and other letters" }).click();
    await expect(results(page).locator("li[data-letter='#']")).toContainText("2 Egg Omelette");

    // They never move (owner's requests 2026-12-06 for a computer, 2026-12-12 for a phone): where
    // they first show, at the top of the list, in the middle and at its very end, all in the window.
    {
      const railTop = () => rail.evaluate((el) => Math.round(el.getBoundingClientRect().top));
      await page.evaluate(() => window.scrollTo(0, 0));
      const first = await railTop();
      for (const at of [0.5, 1]) {
        await page.evaluate(
          (f) => window.scrollTo(0, f * (document.documentElement.scrollHeight - innerHeight)),
          at,
        );
        expect(await railTop()).toBe(first);
        const last = rail.getByRole("button", { name: "Numbers and other letters" });
        await expect(last).toBeInViewport({ ratio: 1 });
        if (phone) {
          // Clear of the phone's tab bar.
          const tabs = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
          const box = (await last.boundingBox())!;
          expect(box.y + box.height).toBeLessThanOrEqual(tabs.y);
        }
      }
    }
  }

  // In another order the letters mean nothing, so they're put away.
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("newest");
  await expect(rail).toHaveCount(0);
});
