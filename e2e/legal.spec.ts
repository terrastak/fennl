import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, useOwnAccount } from "./support";

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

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
    page.getByText(
      /By creating an account, you agree to Fennl’s Terms of Service and acknowledge our Privacy Policy\./,
    ),
  ).toBeVisible();
  // The minimum age is in the terms and policy only (owner's choice 2026-12-10).
  await expect(page.getByText(/You must be 13 or older/)).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);

  await page.getByRole("link", { name: "Privacy Policy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "1. Data controller information" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "privacy@fennl.app" }).first()).toBeVisible();

  await page
    .getByRole("navigation", { name: "Privacy and terms" })
    .getByRole("link", { name: "Terms" })
    .click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("heading", { level: 1, name: "Terms of service" })).toBeVisible();
  await expect(page.getByRole("link", { name: "support@fennl.app" }).first()).toBeVisible();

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
  // ← Back returns to Settings (a Home Screen app has no Back button of its own); opened
  // directly, it goes to the recipes.
  await page.getByRole("link", { name: "← Back" }).click();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  await page.goto("/terms");
  await page.getByRole("link", { name: "← Back" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "All recipes" })).toBeVisible();
});

// H2 part 2 (owner's choices 2026-12-09): Delete account in Settings › Account waits 7 days,
// signed out; signing in before then keeps the account.
test("Delete account: the password confirms it, then signing in again keeps the account", async ({
  page,
  context,
  baseURL,
}) => {
  const email = await useOwnAccount(context, baseURL!);
  await page.goto("/settings/account");
  await page.getByRole("button", { name: "Delete account…" }).click();
  const box = page.getByRole("form", { name: "Delete your account?" });
  await expect(box.getByRole("link", { name: "Download your data" })).toBeVisible();
  await expectAccessible(page);
  await box.getByLabel("Your password").fill("not the password");
  await box.getByRole("button", { name: "Delete account" }).click();
  await expect(box.getByRole("alert")).toHaveText("That password isn't right.");
  await box.getByLabel("Your password").fill(PASSWORD);
  await box.getByRole("button", { name: "Delete account" }).click();

  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("status")).toContainText(
    /^Your account will be deleted on \w+ \d+, \d{4}\. Sign in before then to keep it\.$/,
  );
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "All recipes" })).toBeVisible();
});
