import { expect, test, type Page } from "@playwright/test";
import { premium, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// U37 (owner's choices 2026-12-02): Settings is one page with its own list (Appearance, Recipes |
// Account, Plan and usage, Devices | Export your data), each part at its own address; the left
// panel has no Account item, and old addresses lead to the right part. Nothing on a part moves
// once it has opened (U29).

const PARTS = [
  { name: "Appearance", url: "/settings/appearance" },
  { name: "Recipes", url: "/settings/recipes" },
  { name: "Account", url: "/settings/account" },
  { name: "Plan and usage", url: "/settings/plan" },
  { name: "Devices", url: "/settings/devices" },
  { name: "Export your data", url: "/settings/export" },
];

const settingsList = (page: Page) => page.getByRole("navigation", { name: "Settings" });

/** Records layout shifts that come on their own (not right after a click), from the start. */
async function recordShifts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { fennlShifts: string[] };
    w.fennlShifts = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        hadRecentInput: boolean;
        sources?: { node?: Node | null }[];
      }[]) {
        if (entry.hadRecentInput) continue;
        const what = (entry.sources ?? [])
          .map((source) => source.node)
          .filter((node): node is Node => {
            const element = node instanceof Element ? node : (node?.parentElement ?? null);
            return !element?.closest("[data-held-notices], [data-sync-status]");
          })
          .map((node) => (node.textContent ?? "").trim().slice(0, 40));
        if (what.length > 0) w.fennlShifts.push(...what);
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

const shifts = (page: Page) =>
  page.evaluate(() => (window as unknown as { fennlShifts: string[] }).fennlShifts);

test("Settings: one page with its own list, each part steady, old addresses kept", async ({
  page,
  context,
  baseURL,
  isMobile,
}) => {
  test.setTimeout(120_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // One item for Settings and the account together.
  const main = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  await expect(main.getByRole("link", { name: "Settings" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Account" })).toHaveCount(0);

  if (isMobile) {
    // A phone: the list, then each part on its own with a way back.
    await main.getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await expect(settingsList(page).getByRole("link")).toHaveText(PARTS.map((p) => p.name));
    await settingsList(page).getByRole("link", { name: "Plan and usage" }).click();
    await expect(page).toHaveURL("/settings/plan");
    await expect(page.getByRole("heading", { level: 1, name: "Plan and usage" })).toBeVisible();
    await page.getByRole("link", { name: "← Settings" }).click();
    await expect(page).toHaveURL("/settings");
    await expect(settingsList(page)).toBeVisible();
    return;
  }

  // A computer: Appearance until another part is chosen, the list beside it.
  await main.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Appearance" })).toBeVisible();
  await expect(settingsList(page).getByRole("link", { name: "Appearance" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  for (const part of PARTS) {
    await settingsList(page).getByRole("link", { name: part.name }).click();
    await expect(page).toHaveURL(part.url);
    await expect(page.getByRole("heading", { level: 2, name: part.name })).toBeVisible();
    await expect(settingsList(page).getByRole("link", { name: part.name })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }

  // Each part, opened afresh, fits one laptop screen (a small one, 1280 by 800) and moves nothing
  // as what it shows arrives.
  await page.setViewportSize({ width: 1280, height: 800 });
  await recordShifts(page);
  for (const part of PARTS) {
    await page.goto(part.url);
    await expect(page.getByRole("heading", { level: 2, name: part.name })).toBeVisible();
    await page.waitForTimeout(1500);
    expect(await shifts(page), part.name).toEqual([]);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(height, part.name).toBeLessThanOrEqual(page.viewportSize()!.height);
  }

  // Old addresses lead to their part.
  for (const [from, to] of [
    ["/account", "/settings/plan"],
    ["/account#usage", "/settings/plan"],
    ["/settings#recipes", "/settings/recipes"],
  ] as const) {
    await page.goto(from);
    await expect(page).toHaveURL(to);
  }
});

test("Settings › Recipes: the sample recipe shows what Units and nutrition do, moving nothing", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/settings/recipes");
  const sample = page.getByRole("figure", { name: /sample recipe/ });
  await expect(sample).toContainText("1 cup sugar");
  await expect(sample.locator("mark")).toHaveCount(0);
  const box = async () => (await sample.boundingBox())!;
  const before = await box();

  await page.getByRole("radio", { name: "Metric" }).check({ force: true });
  await expect(sample.locator("mark")).toHaveText(["235 ml", "225 g"]);
  await page.getByRole("radio", { name: "US" }).check({ force: true });
  await expect(sample.locator("mark")).toHaveCount(1);
  await expect(sample).toContainText("1 cup sugar");

  await page.getByLabel("Show nutrition").uncheck();
  await expect(sample).toContainText("Nutrition hidden");
  expect((await box()).height).toBe(before.height);
  await page.getByLabel("Show nutrition").check();
  await expect(sample).toContainText("180 calories");
});
