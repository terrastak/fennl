import { expect, test, type APIRequestContext } from "@playwright/test";
import { makeFamily } from "./family";
import { addRecipe, recipeCard, syncStatus } from "./recipes";

// Leaving, removing, handing over and ending a family (G1 part 4, owner's choices 2026-12-09,
// mockups "Fennl: Family sharing"): each person keeps only the recipes they added; those staying
// see who left; someone removed, the new starter and those in a family that ends get an email.
// The test account's own name is "June Lee"; the second person is "Sarah Lin".

/** The subject of the newest email to an address, from the local dev outbox. */
async function latestSubject(request: APIRequestContext, to: string): Promise<string> {
  let subject = "";
  await expect(async () => {
    const res = await request.get(`/api/dev/outbox?to=${encodeURIComponent(to)}`);
    const emails = (await res.json()) as { subject: string }[];
    subject = emails[0]?.subject ?? "";
    expect(subject).not.toBe("");
  }).toPass({ timeout: 10_000 });
  return subject;
}

test("Someone leaves with their recipes; those staying are told once", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const { other, sarah } = await makeFamily(context, browser, baseURL!);
  await sarah.goto("/");
  await addRecipe(sarah, "Sarah's Squash Soup");
  await expect(syncStatus(sarah)).toHaveText("Saved to cloud");
  await page.goto("/");
  await addRecipe(page, "June's Banana Bread");
  await expect(recipeCard(page, "Sarah's Squash Soup")).toBeVisible({ timeout: 20_000 });

  // Sarah leaves.
  await sarah.goto("/settings/family");
  await sarah.getByRole("button", { name: "Leave the family…" }).click();
  const ask = sarah.getByRole("dialog", { name: "Leave June's family?" });
  await expect(ask).toContainText("Your 1 recipe goes with you, back to your own recipe box.");
  await ask.getByRole("button", { name: "Leave the family" }).click();
  await expect(sarah).toHaveURL(/\/$/);
  await expect(recipeCard(sarah, "Sarah's Squash Soup")).toBeVisible({ timeout: 20_000 });
  await expect(recipeCard(sarah, "June's Banana Bread")).toHaveCount(0);
  await other.close();

  // June is told, once, and Sarah's recipe went with her.
  await page.reload();
  const told = page.getByRole("dialog", { name: "Sarah left the family" });
  await expect(told).toContainText("Sarah’s 1 recipe went with them.", { timeout: 20_000 });
  await told.getByRole("button", { name: "OK" }).click();
  await expect(told).toHaveCount(0);
  await expect(recipeCard(page, "Sarah's Squash Soup")).toHaveCount(0);
  await expect(recipeCard(page, "June's Banana Bread")).toBeVisible();
  await page.reload();
  await expect(recipeCard(page, "June's Banana Bread")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Sarah left the family" })).toHaveCount(0);
});

test("The starter removes someone, who is emailed; the starter isn't told back", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const { other, sarah, emails } = await makeFamily(context, browser, baseURL!);
  await sarah.goto("/");
  await addRecipe(sarah, "Sarah's Squash Soup");
  await expect(syncStatus(sarah)).toHaveText("Saved to cloud");
  await page.goto("/");
  await expect(recipeCard(page, "Sarah's Squash Soup")).toBeVisible({ timeout: 20_000 });

  await page.goto("/settings/family");
  const people = page.getByRole("list", { name: "Who's in the family" });
  await expect(people).toContainText("Joined");
  await expect(people).toContainText("1 recipe");
  await people.getByRole("button", { name: "Remove… Sarah Lin" }).click();
  const ask = page.getByRole("dialog", { name: "Remove Sarah from the family?" });
  await expect(ask).toContainText("Sarah’s 1 recipe goes with them");
  await ask.getByRole("button", { name: "Remove Sarah" }).click();
  await expect(ask).toHaveCount(0);
  await expect(people).not.toContainText("Sarah Lin");
  expect(await latestSubject(other.request, emails.sarah)).toBe(
    "June removed you from their family on Fennl",
  );
  await other.close();

  await page.goto("/");
  await expect(recipeCard(page, "Sarah's Squash Soup")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole("dialog", { name: "Sarah left the family" })).toHaveCount(0);
});

test("Handed over, then ended by the new starter: everyone back in their own recipe box", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const { other, sarah, emails } = await makeFamily(context, browser, baseURL!);
  await page.goto("/");
  await addRecipe(page, "June's Banana Bread");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  await page.goto("/settings/family");
  await page.getByRole("button", { name: "Hand the family to someone else…" }).click();
  const hand = page.getByRole("dialog", { name: "Hand the family to someone else" });
  await expect(hand.getByRole("radio", { name: "Sarah" })).toBeChecked();
  await expect(hand.getByRole("radio", { name: "Stay in the family" })).toBeChecked();
  await hand.getByRole("button", { name: "Hand it to Sarah" }).click();
  await expect(hand).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Leave the family…" })).toBeVisible();
  // Sarah organizes it now, and the list says so.
  await expect(page.getByRole("list", { name: "Who's in the family" })).toContainText(
    "Organizes the family",
  );
  expect(await latestSubject(other.request, emails.sarah)).toBe(
    "June handed you their family on Fennl",
  );

  // Sarah looks after it now, and ends it.
  await sarah.goto("/settings/family");
  await expect(sarah.getByRole("button", { name: "Send invite" })).toBeVisible();
  await sarah.getByRole("button", { name: "End the family…" }).click();
  const end = sarah.getByRole("dialog", { name: "End the family?" });
  await expect(end).toContainText("You keep your 0 recipes and June keeps 1.");
  await expect(end).toContainText("June gets an email saying so.");
  await expect(end).toContainText("This can’t be undone. To share again, start a new family.");
  await end.getByRole("button", { name: "End the family" }).click();
  await expect(sarah).toHaveURL(/\/$/);
  await expect(recipeCard(sarah, "June's Banana Bread")).toHaveCount(0, { timeout: 20_000 });
  await other.close();

  expect(await latestSubject(context.request, emails.brian)).toBe(
    "Sarah ended your family on Fennl",
  );
  await page.goto("/");
  await expect(recipeCard(page, "June's Banana Bread")).toBeVisible();
  await expect(page.getByRole("dialog", { name: /left the family$/ })).toHaveCount(0);
});
