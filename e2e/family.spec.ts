import { expect, test, type Page } from "@playwright/test";
import { addRecipe, recipeCard } from "./recipes";
import {
  PASSWORD,
  linkFromLatestEmail,
  makeCode,
  uniqueEmail,
  useFreshAddress,
  useOwnAccount,
} from "./support";

// Families (G1 part 1, owner's choices 2026-12-09, mockups "Fennl: Family sharing"): the Family
// tab only for those who can use it, an invite by email, and someone with no account making one
// from the invite and joining, after which each sees the other's recipes.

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

test("a family invite: someone with no account joins and sees the family's recipes", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  await useOwnAccount(context, baseURL!);
  await recordShifts(page);

  // Without Family Premium, no Family tab.
  await page.goto("/settings/plan");
  const list = page.getByRole("navigation", { name: "Settings" });
  await expect(list.getByRole("link", { name: "Plan and usage" })).toBeVisible();
  await expect(list.getByRole("link", { name: "Family" })).toHaveCount(0);

  // Family Premium from a code, as a beta tester would have it.
  const code = await makeCode(context.request, {
    tier: "household",
    days: 30,
    allowsSignUp: false,
  });
  const used = await context.request.post("/api/codes/redeem", {
    headers: { origin: baseURL! },
    data: { code },
  });
  expect(used.ok()).toBe(true);
  await page.goto("/");
  await addRecipe(page, "Brian's Banana Bread");

  await page.goto("/settings/family");
  await expect(list.getByRole("link", { name: "Family" })).toBeVisible();
  const people = page.getByRole("list", { name: "Who's in the family" });
  await expect(people).toContainText("(you)");
  await expect(people).toContainText("You organize this family");
  // Nothing on the part, or in Settings' list, moved as it opened (U29).
  expect(await shifts(page)).toEqual([]);
  const invitee = uniqueEmail("sarah");
  await page.getByLabel("Their email address").fill(invitee);
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Invite sent" })).toHaveText(
    `Invite sent to ${invitee}.`,
  );
  await expect(people).toContainText(invitee);
  await expect(page.getByText("2 of 4 places used.")).toBeVisible();
  const join = await linkFromLatestEmail(context.request, invitee);
  expect(join).toMatch(/^\/join\//);

  // Someone else, in their own browser, with no account.
  const other = await browser.newContext({
    baseURL: baseURL!,
    storageState: { cookies: [], origins: [] },
  });
  await useFreshAddress(other);
  const sarah = await other.newPage();
  await sarah.goto(join);
  await expect(sarah.getByRole("heading", { level: 1 })).toHaveText(/invited you to their family$/);
  await sarah.getByRole("link", { name: "Create an account" }).click();
  await expect(sarah.getByLabel(/Invite code|Promo code/)).toHaveCount(0);
  await sarah.getByLabel("Your name").fill("Sarah Lin");
  await sarah.getByLabel("Email").fill(invitee);
  await sarah.getByLabel("Password").fill(PASSWORD);
  await sarah.getByRole("button", { name: "Create account" }).click();
  await expect(sarah).toHaveURL(/\/check-email/);
  await sarah.goto(await linkFromLatestEmail(other.request, invitee));
  // Back to the invite once signed in.
  await sarah.goto("/");
  await expect(sarah).toHaveURL(/\/join\//);
  await sarah.getByRole("button", { name: "Join the family" }).click();
  await expect(recipeCard(sarah, "Brian's Banana Bread")).toBeVisible({ timeout: 20_000 });

  // Sarah has the Family tab too, and sees who's in it; only the starter invites.
  await sarah.goto("/settings/family");
  const theirs = sarah.getByRole("list", { name: "Who's in the family" });
  await expect(theirs).toContainText("Sarah Lin (you)");
  await expect(theirs).toContainText("Organizes the family");
  await expect(sarah.getByLabel("Their email address")).toHaveCount(0);
  await other.close();

  // Brian sees Sarah in the family now.
  await page.reload();
  await expect(people).toContainText("Sarah Lin");
  await expect(people).not.toContainText("waiting to join");
});

test("a join link that no longer works says so", async ({ browser, baseURL }) => {
  const other = await browser.newContext({
    baseURL: baseURL!,
    storageState: { cookies: [], origins: [] },
  });
  const page = await other.newPage();
  await page.goto("/join/not-a-real-invite-link");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This invite doesn't work");
  await expect(page.getByText("This invite is no longer valid. Ask for a new one.")).toBeVisible();
  await other.close();
});
