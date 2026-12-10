import { expect, test } from "@playwright/test";

// H2 (owner's choices 2026-12-09): the privacy policy and terms, open to everyone, linked under
// Sign up (no tick box) and every account screen, and from Settings once signed in. Their
// accessibility in every look is checked by e2e/accessibility.spec.ts.

test("the privacy policy and terms: open signed out, linked from Sign up, steady", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    baseURL: baseURL!,
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const shifts: number[] = [];
    (window as unknown as { fennlShifts: number[] }).fennlShifts = shifts;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { value: number }[]) {
        shifts.push(entry.value);
      }
    }).observe({ type: "layout-shift", buffered: true });
  });

  await page.goto("/sign-up");
  await expect(
    page.getByText(/By creating an account you agree to the Terms and Privacy Policy\./),
  ).toBeVisible();
  // The minimum age is in the terms and policy only (owner's choice 2026-12-10).
  await expect(page.getByText(/You must be 13 or older/)).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);

  await page.getByRole("link", { name: "Privacy Policy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "The short version" })).toBeVisible();
  await expect(page.getByText("Your recipes and photos are never used to train AI.")).toBeVisible();

  await page
    .getByRole("navigation", { name: "Privacy and terms" })
    .getByRole("link", { name: "Terms" })
    .click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("heading", { level: 1, name: "Terms of service" })).toBeVisible();

  // Opened afresh, each page moves nothing as it loads (pages don't jump, U29).
  for (const path of ["/privacy", "/terms"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    expect(
      await page.evaluate(() => (window as unknown as { fennlShifts: number[] }).fennlShifts),
      path,
    ).toEqual([]);
  }
  await context.close();
});

test("signed in: the pages open, and Settings links to them", async ({ page }) => {
  await page.goto("/settings/appearance");
  await page.getByRole("link", { name: "Privacy policy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
});
