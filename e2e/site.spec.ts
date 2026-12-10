import { expect, test } from "@playwright/test";
import { linkFromLatestEmail } from "./support";

// The front page (U57): Home and Join the beta, under /site locally (its own address in
// production, worker/site/site.ts). Signed out, as a visitor sees it.

test("the front page: home, join, asking for an invite, an invite code, steady", async ({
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
  const shifted = () =>
    page.evaluate(() =>
      (window as unknown as { fennlShifts: number[] }).fennlShifts.reduce((a, b) => a + b, 0),
    );

  const home = await page.goto("/site");
  expect(home?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  await expect(
    page.getByRole("heading", { level: 1, name: "Every recipe you love, in one place." }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Other app? You're covered" })).toBeVisible();
  await expect(page.getByText("Prices coming after the beta")).toHaveCount(2);
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    `${baseURL}/sign-in`,
  );
  await page.evaluate(() => document.fonts.ready);
  expect(await shifted()).toBeLessThan(0.01);

  await page.getByRole("banner").getByRole("link", { name: "Join the beta" }).click();
  await expect(page).toHaveURL(/\/site\/join$/);
  await expect(page.getByRole("heading", { level: 1, name: "Join the Fennl beta" })).toBeVisible();

  // Asking for an invite answers in the card's own room.
  const card = page.locator("[data-ask]");
  const before = await card.boundingBox();
  const email = `site-${Date.now()}@example.com`;
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByRole("button", { name: "Ask for an invite" }).click();
  await expect(page.getByText("Check your email.")).toBeVisible();
  expect((await card.boundingBox())?.height).toBe(before?.height);
  expect(await shifted()).toBeLessThan(0.01);

  // The email's link opens Join the beta with its button; pressing it puts the address on the list.
  const link = await linkFromLatestEmail(page.request, email);
  expect(link).toMatch(/^\/site\/join\?confirm=/);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "I'd like an invite" })).toBeHidden();
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await expect(page.getByRole("heading", { name: "You're on the list" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await shifted()).toBeLessThan(0.01);
  await page.goto("/site/join");

  // An invite code goes on to the app's sign-up page with it.
  await page.getByRole("textbox", { name: "Invite code" }).fill("HARBOR-2027");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/sign-up\?code=HARBOR-2027$/);

  await context.close();
});
