import { expect, test } from "@playwright/test";
import { signInAdmin } from "./support";

// Problems (H4, owner's choices 2026-12-09, mockup "Fennl: Problems page"): Records › Problems
// shows the services, then each problem by kind with "New", and the chosen one beside the list;
// Mark fixed moves it to Marked fixed. Records › Usage shows its totals and panels.
test.use({ storageState: { cookies: [], origins: [] } });
test.skip(({ isMobile }) => isMobile, "The admin console is checked on a computer");

test("Records › Problems and Usage: a new problem, opened and marked fixed; the totals", async ({
  page,
  context,
  request,
}, testInfo) => {
  // No digits: runs of them are grouped as N in the kind's words.
  const message = `TypeError: test problem ${Math.random()
    .toString(36)
    .replace(/[^a-z]/g, "")}`;
  const report = await request.post("/api/problems", {
    data: { kind: "error", message, page: "/recipes/abc", release: "e2e" },
  });
  expect(report.status()).toBe(204);
  await request.get("/api/site-check");

  await signInAdmin(page, context, testInfo, "problems");
  const sections = page.getByRole("navigation", { name: "Admin sections" });
  await expect(sections.getByRole("button", { name: /^Problems/ })).toContainText("new");
  await sections.getByRole("button", { name: /^Problems/ }).click();

  const services = page.getByRole("region", { name: "Services" });
  await expect(services).toContainText("Up");
  await expect(services).toContainText("of 100");
  // The Database tile opens its details (2026-12-18): growth, what takes the space, the largest.
  await services.getByRole("button", { name: /^Database/ }).click();
  await expect(page.getByRole("region", { name: "Database", exact: true })).toContainText(
    /Measured|in 30 days|no end in sight/,
  );

  const list = page.getByRole("region", { name: "Problems by kind" });
  const row = list.getByRole("button", { name: new RegExp(message) });
  await expect(row).toContainText("New");
  await row.click();
  const detail = page.getByRole("region", { name: message });
  await expect(detail).toContainText("People’s browsers · /recipes/abc");
  await expect(detail).toContainText("Since e2e");
  await detail.getByRole("button", { name: "Mark fixed" }).click();
  await expect(row).toHaveCount(0);
  await page
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name: "Marked fixed" })
    .click();
  await expect(list.getByRole("button", { name: new RegExp(message) })).toBeVisible();

  await sections.getByRole("button", { name: "Usage" }).click();
  await expect(page.getByRole("region", { name: "At a glance" })).toContainText("People today");
  await expect(page.getByRole("region", { name: "People using Fennl each day" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Recipes added" })).toContainText("From Paprika");
  await expect(page.getByRole("region", { name: "Features used" })).toContainText("Cook mode");
  await expect(page.getByRole("region", { name: "Accounts and totals" })).toContainText("Families");
});
