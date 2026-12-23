import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { linkFromLatestEmail, PASSWORD, useOwnAccount } from "./support";

// U72 (owner's choices 2026-12-23): changing your password from Settings › Account.

const NEW = "lemon-tart-42";

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

test("Change password: problems said beside each box, then changed, with a word by email", async ({
  page,
  context,
  baseURL,
}) => {
  const email = await useOwnAccount(context, baseURL!);
  await page.goto("/settings/account");
  const section = page.getByRole("region", { name: "Password" });
  await expect(section).toContainText(/Last changed \w+ \d+, \d{4}/);
  const opener = section.getByRole("button", { name: "Change password…" });
  await opener.click();
  const current = section.getByLabel("Current password", { exact: true });
  const next = section.getByLabel("New password", { exact: true });
  const confirm = section.getByLabel("Confirm password", { exact: true });
  const save = section.getByRole("button", { name: "Change password", exact: true });
  await expect(current).toBeFocused();

  // Whether the new ones match is said as they're typed, never halfway through.
  await current.fill("not my password");
  await next.fill(NEW);
  await confirm.pressSequentially("lemon-tr");
  await expect(section.getByText("The new passwords don’t match.")).toHaveCount(0);
  await confirm.fill("lemon-trat-42");
  await expect(section.getByText("The new passwords don’t match.")).toBeVisible();
  await section.getByRole("button", { name: "Show new passwords" }).click();
  await expect(next).toHaveAttribute("type", "text");
  await expect(confirm).toHaveAttribute("type", "text");
  await save.click();
  await expect(confirm).toBeFocused();
  await confirm.fill(NEW);
  await expect(section.getByText("They match")).toBeVisible();
  await expectAccessible(page);

  await save.click();
  await expect(section.getByText("That isn’t your current password.")).toBeVisible();
  await expect(current).toBeFocused();

  // Escape closes it, forgetting what was typed; then for real.
  await page.keyboard.press("Escape");
  await expect(current).toHaveCount(0);
  await expect(section.getByRole("button", { name: "Change password…" })).toBeFocused();
  await opener.click();
  await expect(current).toHaveValue("");
  await current.fill(PASSWORD);
  await next.fill(NEW);
  await confirm.fill(NEW);
  await confirm.press("Enter");
  await expect(section.getByRole("status")).toHaveText(
    "Password changed. Your other devices are signed out.",
  );

  // Still signed in here; the email says it, and its button's page is the forgotten password's.
  await page.reload();
  await expect(section).toContainText("Last changed");
  const link = await linkFromLatestEmail(page.request, email, 2);
  expect(link).toBe("/forgot-password");
});

test("Forgot it? sends a link, which works while still signed in", async ({
  page,
  context,
  baseURL,
}) => {
  const email = await useOwnAccount(context, baseURL!);
  await page.goto("/settings/account");
  const section = page.getByRole("region", { name: "Password" });
  await section.getByRole("button", { name: "Change password…" }).click();
  await section.getByRole("button", { name: "Forgot it?" }).click();
  await expect(section.getByRole("status")).toContainText(`We sent a link to ${email}`);
  await expectAccessible(page);

  await page.goto(await linkFromLatestEmail(page.request, email, 2));
  await page.getByLabel("New password").fill(NEW);
  await page.getByLabel("Confirm password").fill(NEW);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByRole("heading", { name: "Password changed" })).toBeVisible();
});
