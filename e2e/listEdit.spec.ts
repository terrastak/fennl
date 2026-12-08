import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gunzipSync, gzipSync, strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// U43 part 3 (owner's choices 2026-12-06): Fennl's columns are the total time, your stars, the
// source and the heart. On a larger screen a row's values can be changed where they are: a click
// on a star sets your stars (on the same star again, clears them), the heart (an outline under the
// pointer) favorites, the source links to its page, and a time, Serves or Last made opens a small
// box under it; Edit source… is in the Source column's right-click menu. The title opens the
// recipe, as a click anywhere else on the row does.

test.skip(({ isMobile }) => isMobile, "Changing values from a row is a larger screen's.");

const SAMPLE = "import-quality/test_paprika/owner-library-sample.paprikarecipes";

/** Title, total time, stars, serves, source, its web address. */
const RECIPES: [string, string, number, string, string, string][] = [
  ["Apple Pie", "1 hr 30 min", 4, "8", "Grandma Ruth", ""],
  ["Banana Bread", "1 hr", 5, "10", "Smitten Kitchen", "https://smittenkitchen.com/banana-bread"],
  ["Chili", "", 3, "6", "NYT Cooking", ""],
  ["Dal", "40 min", 0, "4", "Meera Sodha", ""],
  ["Eggs Benedict", "25 min", 5, "2", "foodnetwork.com - Nancy Fuller", ""],
  [
    "Fudge",
    "2 hr",
    2,
    "24",
    "Taste of Home, adapted from the Farmhouse Rules cookbook by Nancy Fuller and her family, page 112",
    "",
  ],
];

function library(): Buffer {
  const entries = Object.entries(unzipSync(new Uint8Array(readFileSync(SAMPLE))));
  const out: Record<string, Uint8Array> = {};
  RECIPES.forEach(([title, total, rating, servings, source, url], i) => {
    const [name, bytes] = entries[i % entries.length]!;
    const recipe = JSON.parse(strFromU8(gunzipSync(bytes))) as Record<string, unknown>;
    out[`${i}-${name}`] = gzipSync(
      strToU8(
        JSON.stringify({
          ...recipe,
          uid: `EDIT-${i}`,
          hash: `EDIT-HASH-${i}`,
          name: title,
          total_time: total,
          prep_time: "",
          cook_time: "",
          rating,
          servings,
          source,
          source_url: url,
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

async function listOfRecipes(page: Page) {
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  const section = page.getByRole("region", { name: "From Paprika" }).first(); // the newest row (U55)
  await page.locator("[data-import-choose]").setInputFiles({
    name: "Library.paprikarecipes",
    mimeType: "application/zip",
    buffer: library(),
  });
  await section.getByRole("button", { name: `Import ${RECIPES.length} recipes` }).click();
  const bar = page.locator("[data-held-notices]");
  await expect(bar).toContainText(`Imported ${RECIPES.length} new recipes.`, { timeout: 60_000 });
  await bar.getByRole("button", { name: "Close" }).click();
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud", { timeout: 30_000 });
  await page
    .getByRole("group", { name: "Show recipes as" })
    .getByRole("button", { name: "List" })
    .click();
  await expect(page.locator("ul[data-view='list']")).toBeVisible();
}

const row = (page: Page, title: string) =>
  page.locator("ul[data-view='list'] > li[data-recipe-id]").filter({ hasText: title }).first();
const columnsOf = (r: Locator) =>
  r.locator("[data-col]").evaluateAll((cells) => cells.map((c) => c.getAttribute("data-col")));
const top = (r: Locator) => r.evaluate((el) => Math.round(el.getBoundingClientRect().top));
const saved = (page: Page) =>
  expect(syncStatus(page)).toHaveText("Saved to cloud", { timeout: 15_000 });

test("Stars, the heart and the source's link, set and followed from the row", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(150_000);
  await useOwnAccount(context, baseURL!);
  await listOfRecipes(page);
  const bread = row(page, "Banana Bread");
  const dal = row(page, "Dal");
  expect(await columnsOf(bread)).toEqual(["time", "rating", "source", "favorite"]);

  // The source links to the recipe's own page, in a new tab; without an address it's words.
  const link = bread.getByRole("link", { name: /Smitten Kitchen/ });
  await expect(link).toHaveAttribute("href", "https://smittenkitchen.com/banana-bread");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(row(page, "Apple Pie").locator("[data-col='source']")).toHaveText("Grandma Ruth");
  await expect(row(page, "Apple Pie").locator("[data-col='source'] a")).toHaveCount(0);

  // A recipe without stars shows them, and the heart's outline, only under the pointer; nothing
  // on the page moves.
  const stars = dal.getByRole("group", { name: "Your stars" });
  const heart = dal.getByRole("button", { name: "Favorite" });
  await page.mouse.move(5, 5);
  await expect(stars).toHaveCSS("opacity", "0");
  await expect(heart).toHaveCSS("opacity", "0");
  const before = await top(dal);
  await dal.hover({ position: { x: 100, y: 10 } });
  await expect(stars).toHaveCSS("opacity", "1");
  await expect(heart).toHaveCSS("opacity", "1");
  expect(await top(dal)).toBe(before);

  // Three stars, then the heart.
  await stars.getByRole("button", { name: "3 stars" }).click();
  await expect(stars.getByRole("button", { name: "3 stars" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await heart.click();
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  await saved(page);

  // Kept: after a reload, and the favorite counts in Favorites.
  await page.reload();
  await expect(row(page, "Dal")).toBeVisible();
  await expect(
    row(page, "Dal").getByRole("group", { name: "Your stars" }).getByRole("button", {
      name: "3 stars",
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "Dal").getByRole("button", { name: "Favorite" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // The same star again clears them; the heart again takes the favorite away.
  await row(page, "Dal")
    .getByRole("group", { name: "Your stars" })
    .getByRole("button", { name: "3 stars" })
    .click();
  await expect(
    row(page, "Dal").getByRole("group", { name: "Your stars" }).getByRole("button", {
      pressed: true,
    }),
  ).toHaveCount(0);
  await row(page, "Dal").getByRole("button", { name: "Favorite" }).click();
  await expect(row(page, "Dal").getByRole("button", { name: "Favorite" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await saved(page);

  // The pointer moved off the row: its empty stars and heart go again, though the heart just
  // clicked still has the focus (owner's report 2026-12-06).
  await page.mouse.move(5, 5);
  const dalStars = row(page, "Dal").getByRole("group", { name: "Your stars" });
  const dalHeart = row(page, "Dal").getByRole("button", { name: "Favorite" });
  await expect(dalHeart).toBeFocused();
  await expect(dalStars).toHaveCSS("opacity", "0");
  await expect(dalHeart).toHaveCSS("opacity", "0");
  // Reached by the keyboard, they show.
  await page.keyboard.press("Shift+Tab");
  await expect(dalStars).toHaveCSS("opacity", "1");
  await expect(dalHeart).toHaveCSS("opacity", "1");

  // A click elsewhere on the row opens the recipe, as the title does.
  await row(page, "Dal").locator("[class*='cats'], [id^='row-title-']").first().click();
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Dal" })).toBeVisible();
});

test("A time, Serves and Last made changed in a small box; Edit source… from the menu", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(150_000);
  await useOwnAccount(context, baseURL!);
  await listOfRecipes(page);

  // Serves and Last made added, from the Columns panel.
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Columns…" }).click();
  const panel = page.getByRole("dialog", { name: "Columns in the list" });
  await panel.getByRole("button", { name: "Serves (add)" }).click();
  await panel.getByRole("button", { name: "Last made (add)" }).click();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  const pie = row(page, "Apple Pie");
  expect(await columnsOf(pie)).toEqual(["time", "rating", "source", "favorite", "serves", "made"]);
  const pieTop = await top(pie);

  // The total time: its box under it, Enter saves.
  await pie.getByRole("button", { name: "Change total time, 1 hr 30 min" }).click();
  const box = page.getByRole("dialog", { name: "Total time: Apple Pie" });
  await expect(box).toBeVisible();
  await expect(box.getByLabel("Total time")).toBeFocused();
  await expect(box.getByLabel("Total time")).toHaveValue("1 hr 30 min");
  expect(await top(pie)).toBe(pieTop);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  await box.getByLabel("Total time").fill("2 hours");
  await page.keyboard.press("Enter");
  await expect(box).toHaveCount(0);
  await expect(pie.locator("[data-col='time']")).toHaveText("2 hr");
  // The focus is back on the value.
  await expect(pie.getByRole("button", { name: "Change total time, 2 hr" })).toBeFocused();

  // Escape leaves it as it was.
  await pie.getByRole("button", { name: "Change total time, 2 hr" }).click();
  await box.getByLabel("Total time").fill("5 min");
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(pie.locator("[data-col='time']")).toHaveText("2 hr");

  // A recipe without a time says what can be added, under the pointer, whole (owner's request
  // 2026-12-06: no column headings, so "Add" alone doesn't say what).
  const chili = row(page, "Chili");
  await chili.hover({ position: { x: 100, y: 10 } });
  const addTime = chili.getByRole("button", { name: "Change total time" });
  await expect(addTime).toHaveText("Add time");
  expect(await addTime.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await addTime.click();
  await page.getByRole("dialog", { name: "Total time: Chili" }).getByLabel("Total time").fill("45");
  await page.keyboard.press("Enter");
  await expect(chili.locator("[data-col='time']")).toHaveText("45 min");

  // Serves or makes.
  await pie.getByRole("button", { name: "Change serves, Serves 8" }).click();
  const serves = page.getByRole("dialog", { name: "Serves or makes: Apple Pie" });
  await expect(serves.getByLabel("Serves or makes")).toHaveValue("8");
  await serves.getByLabel("Serves or makes").fill("12");
  await serves.getByRole("button", { name: "Save" }).click();
  await expect(pie.locator("[data-col='serves']")).toHaveText("Serves 12");

  // Last made: today, then removed, then another day.
  await pie.getByRole("button", { name: "Change last made, Not made yet" }).click();
  const made = page.getByRole("dialog", { name: "Last made: Apple Pie" });
  await expect(made).toContainText("Not made yet");
  await made.getByRole("button", { name: "I made it today" }).click();
  await expect(pie.locator("[data-col='made']")).toHaveText("Made today");
  await pie.getByRole("button", { name: "Change last made, Made today" }).click();
  await expect(made.getByRole("button", { name: "I made it today" })).toHaveCount(0);
  await made.getByRole("button", { name: "Remove today" }).click();
  await expect(pie.locator("[data-col='made']")).toHaveText("Not made yet");
  await pie.getByRole("button", { name: "Change last made, Not made yet" }).click();
  await made.getByRole("button", { name: "Pick another day…" }).click();
  const day = new Date();
  day.setDate(day.getDate() - 3);
  const pad = (n: number) => String(n).padStart(2, "0");
  await made
    .getByLabel("The day you made it")
    .fill(`${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`);
  await made.getByRole("button", { name: "Save" }).click();
  await expect(pie.locator("[data-col='made']")).toHaveText("Made 3 days ago");

  // Edit source…: from the Source column's right-click menu.
  // Plain words lie under the row's link (which opens the recipe), so the click goes through it.
  await pie.locator("[data-col='source']").click({ button: "right", force: true });
  await page.getByRole("menuitem", { name: "Edit source…" }).click();
  const source = page.getByRole("dialog", { name: "Source: Apple Pie" });
  await expect(source.getByLabel("Source")).toHaveValue("Grandma Ruth");
  await source.getByLabel("Web address").fill("not a web address");
  await source.getByRole("button", { name: "Save" }).click();
  await expect(source).toContainText("That isn’t a web address.");
  await source.getByLabel("Web address").fill("example.com/apple-pie");
  await source.getByRole("button", { name: "Save" }).click();
  await expect(source).toHaveCount(0);
  await expect(pie.getByRole("link", { name: /Grandma Ruth/ })).toHaveAttribute(
    "href",
    "https://example.com/apple-pie",
  );
  // Not offered on another column.
  await pie.locator("[data-col='serves']").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Edit source…" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Kept with the recipe: the recipe page says the same.
  await saved(page);
  expect(await top(pie)).toBe(pieTop);
  const id = await pie.getAttribute("data-recipe-id");
  await page.goto(`/recipes/${id}`);
  await expect(page.getByRole("main")).toContainText("2 hr");
  await expect(page.getByRole("link", { name: /Grandma Ruth/ })).toHaveAttribute(
    "href",
    "https://example.com/apple-pie",
  );
});

test("A long source gets the room the row can spare, then wraps onto a second line", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(150_000);
  await useOwnAccount(context, baseURL!);
  await listOfRecipes(page);
  const cells = page.locator("ul[data-view='list'] > li [data-col='source']");
  const boxes = async () =>
    await cells.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), width: Math.round(r.width) };
      }),
    );
  // A wide window: wider than its set 10rem (160px), the same for every row so the columns line up.
  const wide = await boxes();
  expect(new Set(wide.map((b) => `${b.x},${b.width}`)).size).toBe(1);
  expect(wide[0]!.width).toBeGreaterThan(200);
  const words = (title: string) => row(page, title).locator("[data-col='source'] > *").first();
  const lines = (title: string) =>
    words(title).evaluate((el) => {
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
      return {
        lines: Math.round(el.getBoundingClientRect().height / lineHeight),
        clipped: el.scrollHeight > el.clientHeight + 1,
      };
    });
  // "foodnetwork.com - Nancy Fuller" whole on one line; the longest on two, ending in "…".
  expect(await lines("Eggs Benedict")).toEqual({ lines: 1, clipped: false });
  expect((await lines("Fudge")).lines).toBe(2);
  // Two lines fit in a row: no row is taller for it.
  const height = (title: string) =>
    row(page, title).evaluate((el) => Math.round(el.getBoundingClientRect().height));
  expect(await height("Fudge")).toBe(await height("Apple Pie"));

  // A narrower window: only the room it can spare, never less than its set width; the longest
  // still on two lines, ending in "…".
  await page.setViewportSize({ width: 1100, height: 860 });
  await expect.poll(async () => (await boxes())[0]!.width).toBeLessThan(wide[0]!.width);
  expect((await boxes())[0]!.width).toBeGreaterThanOrEqual(160);
  expect(await lines("Fudge")).toEqual({ lines: 2, clipped: true });
  expect(await height("Fudge")).toBe(await height("Apple Pie"));
});

test("A recipe's right-click menu prints it or moves it to Trash, with Undo", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(150_000);
  await useOwnAccount(context, baseURL!);
  await listOfRecipes(page);

  // Move to Trash: gone from the list at once, with Undo in the count line.
  const dal = row(page, "Dal");
  await dal.getByRole("button", { name: /Change total time/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to Trash" }).click();
  await expect(row(page, "Dal")).toHaveCount(0);
  await expect(page.getByText("Moved “Dal” to Trash.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row(page, "Dal")).toBeVisible();

  // Print this recipe: the printout of just that one.
  await row(page, "Apple Pie")
    .getByRole("button", { name: /Change total time/ })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Print this recipe" }).click();
  await expect(page).toHaveURL(/\/print/);
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Apple Pie");
});
