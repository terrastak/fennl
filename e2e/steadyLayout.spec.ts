import { expect, test, type Page } from "@playwright/test";
import {
  adjust,
  DRAFT_SAVED,
  editorStatus,
  premium,
  quickScale,
  recipeCard,
  syncStatus,
} from "./recipes";
import { useOwnAccount } from "./support";

// U29 (owner's rule 2026-11-30): once a page has rendered, nothing on it moves unless the person
// moved it. Scaling a recipe changes its amounts in place: no line, note or button appears or goes
// and pushes the ingredients or the directions (it used to: "Changes here haven't synced yet."
// under the title for a moment, and the sentence under the amount buttons, now gone: owner's choice
// 2026-11-30). A cover photo loading, Free's "Editing is paused" notice and a scale that couldn't
// be saved (both said at the bottom of the window, over the page) move nothing either.

/** Records the page's layout shifts from the start (the browser's own measure of things moving). */
async function recordShifts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as {
      fennlShifts: { value: number; input: boolean; what: string[] }[];
    };
    w.fennlShifts = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        value: number;
        hadRecentInput: boolean;
        sources?: { node?: Node | null }[];
      }[]) {
        // What moved, so a failure says (the start of each moved element's words), leaving out
        // the notices held at the bottom of the window and the frame's status: the browser counts a
        // held notice as moving when one above it goes, though it stays where it is on the screen,
        // and the status changes width as it changes ("Still moving" in spec.md U29).
        const what = (entry.sources ?? [])
          .map((source) => source.node)
          .filter((node): node is Node => {
            const element = node instanceof Element ? node : (node?.parentElement ?? null);
            return !element?.closest("[data-held-notices], [data-sync-status]");
          })
          .map((node) => (node.textContent ?? "").trim().slice(0, 40));
        if (what.length === 0 && entry.sources?.length) continue;
        w.fennlShifts.push({ value: entry.value, input: entry.hadRecentInput, what });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

const shiftsSoFar = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { fennlShifts: { value: number; input: boolean }[] }).fennlShifts
        .length,
  );

/** Shifts after the `from`th that came on their own, not right after a tap or click. */
const shiftsOnTheirOwn = (page: Page, from: number) =>
  page.evaluate(
    (n) =>
      (window as unknown as { fennlShifts: { value: number; input: boolean }[] }).fennlShifts
        .slice(n)
        .filter((shift) => !shift.input && shift.value > 0.001),
    from,
  );

/** Where something starts on the page (from the page's top, so scrolling doesn't count). */
const topOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY));

test("Scaling a recipe moves nothing on its page", async ({ page, context, baseURL }) => {
  await recordShifts(page);
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await page.getByRole("button", { name: /sample recipes to try/ }).click();
  await expect(recipeCard(page, "Buttermilk Pancakes")).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.getByRole("link", { name: /Buttermilk Pancakes/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Buttermilk Pancakes" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Ingredients" })).toContainText(
    "2 cups all-purpose flour",
  );

  const list = "section[aria-labelledby=ingredients-title] ul";
  const directions = "section[aria-labelledby=method-title]";
  const start = { list: await topOf(page, list), directions: await topOf(page, directions) };
  const from = await shiftsSoFar(page);

  const steps: [string, () => Promise<unknown>][] = [
    ["2×", () => quickScale(page, "2×")],
    ["½×", () => quickScale(page, "½×")],
    ["As written", () => quickScale(page, "As written")],
    [
      "metric",
      () =>
        adjust(page, (panel) =>
          panel.getByLabel("Units", { exact: true }).selectOption({ label: "Metric" }),
        ),
    ],
    [
      "units as written",
      () =>
        adjust(page, (panel) =>
          panel.getByLabel("Units", { exact: true }).selectOption({ label: "As written" }),
        ),
    ],
  ];
  for (const [name, act] of steps) {
    await act();
    // Saved for the household: a status that came and went while saving would show by now.
    await expect(syncStatus(page)).toHaveText("Saved to cloud");
    await page.waitForTimeout(1500);
    expect(await topOf(page, list), `the ingredients after ${name}`).toBe(start.list);
    expect(await topOf(page, directions), `the directions after ${name}`).toBe(start.directions);
  }
  // The amounts did change (doubled, then halved), in place.
  await quickScale(page, "2×");
  await expect(
    page.getByRole("region", { name: "Ingredients" }).locator("mark", { hasText: "4 cups" }),
  ).toHaveCount(2);
  expect(await topOf(page, directions)).toBe(start.directions);
  expect(await shiftsOnTheirOwn(page, from)).toEqual([]);
});

/** Records where something starts on every frame from the start, to see whether it ever moved. */
async function recordTops(page: Page, selector: string) {
  await page.addInitScript((sel) => {
    const w = window as unknown as { fennlTops: number[] };
    w.fennlTops = [];
    const tick = () => {
      const el = document.querySelector(sel);
      if (el) {
        const top = Math.round(el.getBoundingClientRect().top + window.scrollY);
        if (w.fennlTops[w.fennlTops.length - 1] !== top) w.fennlTops.push(top);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, selector);
}

test("A recipe's cover photo loading moves nothing on its page", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Test pesto");
  await page.getByRole("textbox", { name: "Ingredients" }).fill("2 cups basil\n½ cup Parmesan");
  await page.getByRole("textbox", { name: "Directions" }).fill("Blend.");
  await page
    .getByRole("region", { name: "Photos" })
    .locator('input[type="file"][multiple]')
    .setInputFiles(["test_images/Image_shakshuka.png"]);
  await expect(
    page.getByRole("list", { name: "Photos, the first is the cover" }).getByRole("listitem"),
  ).toHaveCount(1, { timeout: 60_000 });
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Test pesto" })).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // Opened afresh at its address: the page draws, then the photo comes.
  const ingredients = "section[aria-labelledby=ingredients-title]";
  await recordShifts(page);
  await recordTops(page, ingredients);
  await page.goto(page.url());
  const cover = page.getByRole("img", { name: "Test pesto", exact: true });
  await expect(cover).toBeVisible();
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.complete)).toBe(true);
  await page.waitForTimeout(1000);
  const tops = await page.evaluate(() => (window as unknown as { fennlTops: number[] }).fennlTops);
  expect(tops, "where the ingredients started, frame by frame").toHaveLength(1);
  expect(await shiftsOnTheirOwn(page, 0)).toEqual([]);
});

test("Free offline: the paused notice and a scale that couldn't be saved move nothing", async ({
  page,
  context,
  baseURL,
}) => {
  await recordShifts(page);
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await page.getByRole("button", { name: /sample recipes to try/ }).click();
  await expect(recipeCard(page, "Buttermilk Pancakes")).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.getByRole("link", { name: /Buttermilk Pancakes/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Buttermilk Pancakes" })).toBeVisible();
  await page.waitForTimeout(500);

  const list = "section[aria-labelledby=ingredients-title] ul";
  const directions = "section[aria-labelledby=method-title]";
  const start = { list: await topOf(page, list), directions: await topOf(page, directions) };
  const from = await shiftsSoFar(page);

  // Going offline brings Free's notice, held at the bottom of the window over the page.
  await context.setOffline(true);
  await expect(page.getByText(/You’re offline. Editing is paused/)).toBeVisible();
  await page.waitForTimeout(500);
  expect(await topOf(page, list), "the ingredients after going offline").toBe(start.list);
  expect(await shiftsOnTheirOwn(page, from)).toEqual([]);

  // A scale that can't be saved says so in that same notice (one notice, not two, over the page),
  // and goes from it once the recipe is back as written.
  const paused = page.getByRole("alert").filter({ hasText: /You’re offline. Editing is paused/ });
  const onlyHere = "A scale you choose shows on this device only until then.";
  await quickScale(page, "2×");
  await expect(paused).toContainText(onlyHere);
  await expect(page.getByRole("alert").filter({ hasText: /couldn’t be saved/ })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await topOf(page, list), "the ingredients after 2×").toBe(start.list);
  expect(await topOf(page, directions), "the directions after 2×").toBe(start.directions);
  await quickScale(page, "As written");
  await expect(paused).not.toContainText(onlyHere);
  await page.waitForTimeout(500);
  expect(await topOf(page, list), "the ingredients after As written").toBe(start.list);

  // Doubled again, then back online: the notice goes, the scale is saved for the household, and
  // nothing moves.
  await quickScale(page, "2×");
  await expect(paused).toContainText(onlyHere);
  await context.setOffline(false);
  await expect(page.getByText(/You’re offline. Editing is paused/)).toHaveCount(0);
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await expect(page.getByRole("alert").filter({ hasText: /scale/ })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await topOf(page, list), "the ingredients back online").toBe(start.list);
  expect(await shiftsOnTheirOwn(page, from)).toEqual([]);
  await page.reload();
  await expect(
    page
      .getByRole("region", { name: "Ingredients" })
      .getByRole("group", { name: "Amount" })
      .getByRole("button", { name: "2×" }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("In the editor on a computer, nothing under Categories moves as they and their suggestions load", async ({
  page,
  context,
  baseURL,
}, info) => {
  // On a phone they're listed under the chips, below the screen as the editor opens.
  test.skip(info.project.name === "phone", "a computer's layout");
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await page.getByRole("button", { name: /sample recipes to try/ }).click();
  await expect(recipeCard(page, "Green Chile Stew")).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.getByRole("link", { name: /Buttermilk Pancakes/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Buttermilk Pancakes" })).toBeVisible();
  // The editor opened afresh at its address: its categories and its boxes load, then the
  // suggestions come (Mexican, from the other recipes' ingredients), a moment after it draws. Notes,
  // under the categories, stays where it first drew.
  const notes = "section[data-list=notes]";
  await recordTops(page, notes);
  await page.goto(`${page.url()}/edit`);
  await expect(
    page.getByRole("region", { name: "Categories" }).getByRole("button", { name: /Mexican/ }),
  ).toBeVisible();
  await page.waitForTimeout(500);
  const tops = await page.evaluate(() => (window as unknown as { fennlTops: number[] }).fennlTops);
  expect(tops, "where Notes started, frame by frame").toHaveLength(1);
});
