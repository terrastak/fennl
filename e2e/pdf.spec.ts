import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { premium, syncStatus } from "./recipes";
import { showFolded, testSetup, useOwnAccount } from "./support";

// Phase E12: recipes imported from a PDF. The PDF is opened on the device; the recipes are found
// (the local test server's stand-in AI starts a recipe at each text page's first line), then each
// is read into a draft waiting for review. Dropped on the Import page (U55 part 2) every recipe
// found is read at once, unless that would pass the month's AI imports: only then are they listed
// to check, correct and untick.

/** This account's AI imports a month, as the admin console sets an exception (limit_override). */
async function aiImportsPerMonth(context: BrowserContext, baseURL: string, value: number) {
  const res = await context.request.get("/api/household", { headers: { origin: baseURL } });
  const { id } = (await res.json()) as { id: string };
  await testSetup(context.request, {
    kind: "limitOverride",
    householdId: id,
    key: "ai_imports_per_month",
    value,
  });
}

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .exclude("iframe")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

test("Premium: a PDF's recipes are all read at once when the month's AI imports allow", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(150_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.locator("[data-import-choose]").setInputFiles("test_images/family-cookbook.pdf");
  const section = page.getByRole("region", { name: "From a PDF" });
  await expect(section).toContainText("Found 4 recipes. They’re waiting for review below.", {
    timeout: 90_000,
  });
  await expect(section.getByRole("list", { name: "Recipes to import" })).toHaveCount(0);
});

test("Premium: past the month's AI imports, a PDF's recipes are listed to check and untick", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(150_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await aiImportsPerMonth(context, baseURL!, 3);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.locator("[data-import-choose]").setInputFiles("test_images/family-cookbook.pdf");
  const section = page.getByRole("region", { name: "From a PDF" });

  // Four "recipes" by the stand-in's rule: the contents page, three recipes, and page 4, which
  // is the end of the soup.
  const list = section.getByRole("list", { name: "Recipes to import" });
  await expect(
    section.getByRole("heading", { name: /4 recipes found in family-cookbook\.pdf/ }),
  ).toBeVisible({
    timeout: 60_000,
  });
  await expect(list.getByRole("listitem")).toHaveCount(4);
  await expect(section).toContainText(
    "Reading all 4 would pass this month’s AI imports (3 left). Untick the ones to leave for now.",
  );
  await expect(list.getByRole("img", { name: "Page 2" })).toBeVisible();
  await expectAccessible(page);

  // Not the contents page; the soup runs on to page 4, so page 4 isn't a recipe of its own.
  await section.getByRole("checkbox", { name: "Import recipe 1" }).uncheck();
  await section.getByRole("checkbox", { name: "Import recipe 4" }).uncheck();
  const titles = section.getByRole("textbox", { name: "Title" });
  await expect(titles.nth(1)).toHaveValue("Lemon Bars");
  await expect(titles.nth(2)).toHaveValue("Brown Butter Shortbread");
  await section.getByRole("spinbutton", { name: "Last page" }).nth(2).fill("4");
  await titles.nth(2).fill("Brown Butter Shortbread and Tomato Soup");

  await section.getByRole("button", { name: "Read 2 recipes" }).click();
  await expect(section).toContainText("Found 2 recipes. They’re waiting for review below.", {
    timeout: 60_000,
  });
  const waiting = page.getByRole("region", { name: "Waiting for review" });
  await expect(waiting.getByRole("link", { name: "Lemon Bars" })).toBeVisible();
  await waiting.getByRole("link", { name: "Brown Butter Shortbread and Tomato Soup" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Review the import" })).toBeVisible();
  // What to check it against, in the source pane's words (U23 slice 6).
  await expect(page.getByText(/^Check it against the pages?, fix/)).toBeVisible();
  // Its pages, kept with it.
  const source = page.getByRole("region", { name: "The pages" });
  await showFolded(
    source.getByRole("button", { name: "Show the pages" }),
    source.getByRole("img", { name: "Page 2" }),
  );
  await expect(source.getByRole("img", { name: "Page 2" })).toBeVisible();

  // Both drafts read cleanly, so they can be saved together from the list.
  await page.goto("/import");
  await waiting.getByRole("button", { name: "Select all" }).click();
  await expect(waiting.getByRole("checkbox", { name: "Select Lemon Bars" })).toBeChecked();
  await expect(waiting).toContainText("2 of 2 selected");
  await waiting.getByRole("button", { name: "Save selected" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved 2 recipes." })).toBeVisible({
    timeout: 30_000,
  });
  await expect(waiting.getByRole("link")).toHaveCount(0);
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.goto("/");
  await page.getByRole("link", { name: "Lemon Bars" }).first().click();
  // The page it was read from (page 2), kept with it.
  const original = page.getByRole("region", { name: "The original" });
  await expect(
    original.getByRole("button", { name: "Open the original full screen" }),
  ).toBeVisible();
});

test("Free: reading recipes from PDFs is part of Premium", async ({ page, context, baseURL }) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  // Chosen anyway (U55): its row says so, and nothing is read.
  await page.locator("[data-import-choose]").setInputFiles("test_images/family-cookbook.pdf");
  const section = page.getByRole("region", { name: "From a PDF" });
  await expect(section).toContainText("Reading recipes from PDFs is part of Premium.");
  await expect(section.getByRole("heading", { name: /recipes found/ })).toHaveCount(0);
});
