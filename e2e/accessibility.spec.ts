import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const PAGES = [
  "/",
  "/import",
  "/settings",
  "/settings/recipes",
  "/settings/account",
  "/settings/plan",
  "/settings/devices",
  "/settings/export",
  "/feedback",
  "/not-a-page",
];
// Account screens, checked signed out.
const ACCOUNT_PAGES = [
  "/sign-in",
  "/sign-up",
  "/check-email",
  "/forgot-password",
  "/reset-password?token=example",
  "/email-confirmed?error=invalid_token",
  "/verify-email-change?token=example",
  "/admin",
  "/privacy",
  "/terms",
];
const LOOKS = [
  { name: "Harbor light", scheme: "harbor", mode: "light" },
  { name: "Harbor dark", scheme: "harbor", mode: "dark" },
  { name: "Heirloom light", scheme: "heirloom", mode: "light" },
  { name: "Heirloom dark", scheme: "heirloom", mode: "dark" },
] as const;

// Each page is loaded once and checked in every look, switched in place as the app switches it
// (the data-scheme and data-mode attributes on <html> that tokens.css reads), rather than loaded
// again for each look: the same checks, a quarter of the page loads (owner's rule 2026-12-07:
// testing never takes longer than the change).
for (const path of PAGES) {
  test(`${path} has no automatically detectable accessibility problems, in every look`, async ({
    page,
  }) => {
    await expectNoViolations(page, path);
  });
}

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  for (const path of ACCOUNT_PAGES) {
    test(`${path} has no automatically detectable accessibility problems, in every look`, async ({
      page,
    }) => {
      await expectNoViolations(page, path);
    });
  }
});

async function expectNoViolations(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // Signed in, what the page loads (the list, the plan's figures) is there before any look is
  // checked, so every look checks the same page.
  const status = page.locator("[data-sync-status]:visible");
  if ((await status.count()) > 0) await expect(status).toHaveText("Saved to cloud");
  // Nothing eases between looks, so each is checked in its own colours.
  await page.addStyleTag({
    content: "*, *::before, *::after { transition: none !important; animation: none !important; }",
  });
  const problems: string[] = [];
  for (const look of LOOKS) {
    await page.evaluate(({ scheme, mode }) => {
      const root = document.documentElement;
      if (scheme === "heirloom") root.dataset.scheme = "heirloom";
      else delete root.dataset.scheme;
      root.dataset.mode = mode;
    }, look);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
      .analyze();
    problems.push(...results.violations.map((v) => `${look.name}: ${v.id}: ${v.help}`));
  }
  expect(problems).toEqual([]);
}
