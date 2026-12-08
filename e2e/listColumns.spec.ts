import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gunzipSync, gzipSync, strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// U43 part 2 (owner's choices 2026-12-05): on a larger screen the list's columns are the person's.
// A right-click on a value sorts by it, moves it, hides it or adds a column after it; ⋯ ›
// Columns… opens the panel (drag, arrow keys, ✕, +, the categories under the title, Put back
// Fennl's columns). No headings. They follow the account. A window too narrow for them leaves
// columns off from the right-hand end, and the panel says so. New orders: quickest, top rated,
// last made.

test.skip(({ isMobile }) => isMobile, "Columns are a larger screen's.");

const SAMPLE = "import-quality/test_paprika/owner-library-sample.paprikarecipes";

/** Title, total time, prep, stars, serves, where it's from. */
const RECIPES: [string, string, string, number, string, string][] = [
  ["Apple Pie", "1 hr 30 min", "30 min", 4, "8", "Grandma Ruth"],
  ["Banana Bread", "1 hr", "15 min", 5, "10", "Smitten Kitchen"],
  ["Chili", "45 min", "10 min", 3, "6", "NYT Cooking"],
  ["Dal", "40 min", "10 min", 0, "4", "Meera Sodha"],
  ["Eggs Benedict", "25 min", "10 min", 5, "2", "Bon Appétit"],
  ["Fudge", "2 hr", "15 min", 2, "24", "Mom"],
];

function library(): Buffer {
  const entries = Object.entries(unzipSync(new Uint8Array(readFileSync(SAMPLE))));
  const out: Record<string, Uint8Array> = {};
  RECIPES.forEach(([title, total, prep, rating, servings, source], i) => {
    const [name, bytes] = entries[i % entries.length]!;
    const recipe = JSON.parse(strFromU8(gunzipSync(bytes))) as Record<string, unknown>;
    out[`${i}-${name}`] = gzipSync(
      strToU8(
        JSON.stringify({
          ...recipe,
          uid: `COLS-${i}`,
          hash: `COLS-HASH-${i}`,
          name: title,
          total_time: total,
          prep_time: prep,
          cook_time: "",
          rating,
          servings,
          source,
          source_url: "",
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

async function listOfRecipes(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: 860 });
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

const rows = (page: Page) => page.locator("ul[data-view='list'] > li[data-recipe-id]");
const row = (page: Page, title: string) => rows(page).filter({ hasText: title }).first();
/** The columns a row shows, in order. */
const columnsOf = (r: Locator) =>
  r.locator("[data-col]").evaluateAll((cells) => cells.map((c) => c.getAttribute("data-col")));
const order = (page: Page) =>
  rows(page).evaluateAll((items) =>
    items.map((li) => li.querySelector("[id^='row-title-']")?.textContent),
  );
const menu = (page: Page) => page.getByRole("menu").first();

test("Columns by right-click: sort, move, hide and add, kept with the account", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(150_000);
  await useOwnAccount(context, baseURL!);
  await listOfRecipes(page);
  const pie = row(page, "Apple Pie");
  // Fennl's columns, no headings.
  expect(await columnsOf(pie)).toEqual(["time", "rating", "source", "favorite"]);
  await expect(pie.locator("[data-col='time']")).toHaveText("1 hr 30 min");

  // Right-click the stars: the column's menu, with Sort by.
  await pie.locator("[data-col='rating']").click({ button: "right" });
  await expect(menu(page)).toHaveAccessibleName("Your stars");
  // The first choice has the focus, so the arrow keys work at once: the recipe's own (Print this
  // recipe, Move to Trash), then the column's.
  await expect(page.getByRole("menuitem", { name: "Print this recipe" })).toBeFocused();
  await expect(page.getByRole("menuitem", { name: "Move to Trash" })).toBeVisible();
  await page.getByRole("menuitem", { name: /Sort by your stars/ }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Sort by" })).toHaveValue("rating");
  expect(await order(page)).toEqual([
    "Banana Bread",
    "Eggs Benedict",
    "Apple Pie",
    "Chili",
    "Fudge",
    "Dal",
  ]);
  // In another order the letters go, as before.
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("time");
  expect((await order(page))[0]).toBe("Eggs Benedict");
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("title");

  // Move left, then right with Alt and the arrow, the menu staying open.
  // Plain words lie under the row's link (which opens the recipe), so the click goes through it.
  await pie.locator("[data-col='source']").click({ button: "right", force: true });
  await expect(menu(page)).toHaveAccessibleName("Source");
  await page.getByRole("menuitem", { name: "Move left" }).click();
  expect(await columnsOf(pie)).toEqual(["time", "source", "rating", "favorite"]);
  await pie.locator("[data-col='source']").click({ button: "right", force: true });
  await page.keyboard.press("Alt+ArrowRight");
  await expect(menu(page)).toBeVisible();
  expect(await columnsOf(pie)).toEqual(["time", "rating", "source", "favorite"]);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  // Add a column after it, from the submenu (by the keyboard: → opens it).
  await page.getByRole("menuitem", { name: "Add a column" }).focus();
  await page.keyboard.press("ArrowRight");
  const add = page.getByRole("menu", { name: "Add a column" });
  await expect(add).toBeVisible();
  await add.getByRole("menuitem", { name: "Serves" }).click();
  expect(await columnsOf(pie)).toEqual(["time", "rating", "source", "serves", "favorite"]);
  await expect(pie.locator("[data-col='serves']")).toHaveText("Serves 8");

  // Hide one.
  await pie.locator("[data-col='rating']").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Hide “Your stars”" }).click();
  expect(await columnsOf(pie)).toEqual(["time", "source", "serves", "favorite"]);

  // Escape closes the menu; nothing on the page moved while it was open.
  const top = await pie.evaluate((el) => el.getBoundingClientRect().top);
  await pie.locator("[data-col='time']").click({ button: "right" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  expect(await pie.evaluate((el) => el.getBoundingClientRect().top)).toBe(top);

  // Kept with the account: still there after a reload.
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.reload();
  await expect(row(page, "Apple Pie")).toBeVisible();
  expect(await columnsOf(row(page, "Apple Pie"))).toEqual(["time", "source", "serves", "favorite"]);
});

test("The Columns panel: drag, arrow keys, add, remove, categories, put back; no room", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(150_000);
  await useOwnAccount(context, baseURL!);
  // A wide window: room for six columns beside the title.
  await listOfRecipes(page, 1440);
  const pie = row(page, "Apple Pie");
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Columns…" }).click();
  const panel = page.getByRole("dialog", { name: "Columns in the list" });
  await expect(panel).toBeVisible();
  const shown = panel.getByRole("list", { name: "Columns shown" });
  const shownNames = () => shown.getByRole("listitem").allTextContents();
  await expect(shown.getByRole("listitem")).toHaveText([
    "Total time",
    "Your stars",
    "Source",
    "Favorite",
  ]);
  await expect(panel.getByRole("button", { name: "Put back Fennl’s columns" })).toBeDisabled();

  // Add two, from the panel's list.
  await panel.getByRole("button", { name: "Prep time (add)" }).click();
  await panel.getByRole("button", { name: "Last made (add)" }).click();
  expect(await columnsOf(pie)).toEqual(["time", "rating", "source", "favorite", "prep", "made"]);
  await expect(pie.locator("[data-col='prep']")).toHaveText("Prep 30 min");
  await expect(pie.locator("[data-col='made']")).toHaveText("Not made yet");
  await expect(pie.locator("[data-col='source']")).toHaveText("Grandma Ruth");

  // The arrow keys on a handle move it.
  const favoriteHandle = panel.getByRole("button", { name: "Move Favorite", exact: true });
  await favoriteHandle.focus();
  await page.keyboard.press("ArrowDown");
  // The handle keeps the focus as it moves, so the next press moves it again.
  await expect(favoriteHandle).toBeFocused();
  await page.keyboard.press("ArrowDown");
  expect(await columnsOf(pie)).toEqual(["time", "rating", "source", "prep", "made", "favorite"]);

  // Dragged by its name (owner's request 2026-12-06, as the left panel's categories move): it
  // lifts off as a card under the mouse, its place stays outlined, a line shows where it goes,
  // and nothing changes until it's let go. Last made to the top.
  const lastMade = shown.getByRole("listitem").filter({ hasText: "Last made" });
  const from = (await lastMade.getByText("Last made").boundingBox())!;
  const to = (await panel
    .getByRole("button", { name: "Move Total time", exact: true })
    .boundingBox())!;
  const before = await columnsOf(pie);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + 2, { steps: 8 });
  const card = page.locator("[data-drag-lifted]");
  await expect(card).toHaveText("Last made");
  // Flat, not tilted (owner's choice 2026-12-06: a see-through grey bar).
  await expect(card).toHaveCSS("transform", "none");
  await expect(page.locator("[data-drop-line]")).toHaveCount(1);
  await expect(lastMade).toHaveClass(/from/);
  expect(await shownNames()).toHaveLength(before.length);
  expect(await columnsOf(pie)).toEqual(before);
  // The card stays just under the mouse as it moves.
  const cardBox = (await card.boundingBox())!;
  expect(cardBox.y).toBeGreaterThan(to.y + 2);
  expect(cardBox.y).toBeLessThan(to.y + 2 + cardBox.height);
  await page.mouse.up();
  await expect(card).toHaveCount(0);
  await expect(page.locator("[data-drop-line]")).toHaveCount(0);
  expect(await columnsOf(pie)).toEqual(["made", "time", "rating", "source", "prep", "favorite"]);

  // Escape while it's held puts it down where it was, the panel staying open.
  const fav = (await shown.getByText("Favorite").boundingBox())!;
  await page.mouse.move(fav.x + 4, fav.y + fav.height / 2);
  await page.mouse.down();
  await page.mouse.move(fav.x + 4, to.y + 2, { steps: 6 });
  await expect(card).toHaveText("Favorite");
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await page.mouse.up();
  await expect(panel).toBeVisible();
  expect(await columnsOf(pie)).toEqual(["made", "time", "rating", "source", "prep", "favorite"]);

  // ✕ removes one; the categories can go from under the title.
  await panel.getByRole("button", { name: "Remove Your stars" }).click();
  expect(await columnsOf(pie)).toEqual(["made", "time", "source", "prep", "favorite"]);
  await expect(pie.locator("[class*='cats']")).toHaveCount(1);
  await panel.getByRole("checkbox", { name: "Categories under the title" }).uncheck();
  await expect(pie.locator("[class*='cats']")).toHaveCount(0);

  // A narrow window: the last columns are left off, and the panel says which.
  await page.setViewportSize({ width: 1000, height: 860 });
  await expect.poll(() => columnsOf(pie)).not.toContain("favorite");
  const cut = (await columnsOf(pie)).length;
  expect(cut).toBeGreaterThan(0);
  expect(cut).toBeLessThan(5);
  await expect(shown.getByRole("listitem").last()).toContainText("no room in this window");
  await page.setViewportSize({ width: 1440, height: 860 });
  await expect.poll(() => columnsOf(pie)).toContain("favorite");

  // Put back Fennl's columns.
  await panel.getByRole("button", { name: "Put back Fennl’s columns" }).click();
  expect(await columnsOf(pie)).toEqual(["time", "rating", "source", "favorite"]);
  await expect(pie.locator("[class*='cats']")).toHaveCount(1);
  expect(await shownNames()).toHaveLength(4);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
});
