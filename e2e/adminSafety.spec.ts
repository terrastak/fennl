import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { premium } from "./recipes";
import { signInAdmin, signUpConfirmed, useFreshAddress } from "./support";

// H2 part 3: the admin looks at an account's photos full size and removes one (never uploaded
// again), then suspends the account; the person then sees only the suspended page, with no
// Download once "Illegal content" is ticked (both boxes start unticked, owner's choice 2026-12-10).
test.use({ storageState: { cookies: [], origins: [] } });

test("an admin removes a photo and suspends the account", async ({
  page,
  context,
  browser,
  baseURL,
  isMobile,
}, testInfo) => {
  test.skip(isMobile, "The admin console is checked on a computer");
  await useFreshAddress(context);

  // Someone with Premium and one photo.
  const person = await browser.newContext({
    baseURL: baseURL!,
    storageState: { cookies: [], origins: [] },
  });
  await useFreshAddress(person);
  const name = `Rory Vance ${Date.now().toString(36)}`;
  const email = await signUpConfirmed(person, baseURL!, name);
  await premium(person, baseURL!);
  const session = (await (await person.request.get("/api/auth/get-session")).json()) as {
    user: { id: string };
  };
  const bytes = readFileSync("test_images/FN2.png");
  const upload = () =>
    person.request.post(`/api/images/upload?owner=${session.user.id}`, {
      headers: { origin: baseURL!, "content-type": "image/png" },
      data: bytes,
    });
  expect((await upload()).ok()).toBe(true);

  await signInAdmin(page, context, testInfo, "safety");
  await page.getByLabel("Email or name").fill(email);
  await page.getByRole("button", { name: "Find" }).click();
  await page.getByRole("list", { name: "Matching accounts" }).getByRole("button", { name }).click();
  const tools = page.getByRole("region", { name: "Everything you can do" });

  // Photos: opened full size in the photo viewer, then removed with a reason and the passkey.
  await tools.getByRole("button", { name: "Photos…" }).click();
  const photos = page.getByRole("region", { name: "Photos" });
  await photos.getByRole("button", { name: /^Open photo 1/ }).click();
  const viewer = page.getByRole("dialog");
  await expect(viewer.locator("img").first()).toBeVisible();
  await viewer.getByRole("button", { name: "Remove photo…" }).click();
  await expect(viewer).toHaveCount(0);
  await photos.getByLabel("Reason (kept in the admin log)").fill("Not a recipe photo");
  await photos.getByRole("button", { name: /^Remove photo/ }).click();
  await expect(photos.getByRole("status")).toContainText("Nobody can upload it again");
  await expect(photos).toContainText("No photos.");
  const again = await upload();
  expect(again.status()).toBe(403);
  expect(await again.json()).toMatchObject({ error: "photo_not_allowed" });

  // Suspend: both boxes start unticked; the admin ticks "Illegal content" only.
  await tools.getByRole("button", { name: /^Suspend account…/ }).click();
  const suspend = page.getByRole("region", { name: "Suspension" });
  await expect(suspend.getByLabel(/^Illegal content/)).not.toBeChecked();
  await expect(suspend.getByLabel("Email them")).not.toBeChecked();
  await suspend.getByLabel(/^Illegal content/).check();
  await suspend.getByLabel("What to tell them (optional)").fill("Your photos broke the terms.");
  await suspend.getByLabel("Reason (kept in the admin log)").fill("Reported photos");
  await suspend.getByRole("button", { name: /^Suspend account/ }).click();
  await expect(suspend.getByRole("status")).toHaveText("Suspended. It’s in the admin log.");
  await expect(page.locator("header, main").first()).toContainText("Suspended");

  // The person sees only the suspended page, with no Download.
  const theirs = await person.newPage();
  await theirs.goto("/");
  await expect(
    theirs.getByRole("heading", { level: 1, name: "Your account is suspended" }),
  ).toBeVisible();
  await expect(theirs.getByText("Your photos broke the terms.")).toBeVisible();
  await expect(theirs.getByRole("link", { name: "Download your recipes" })).toHaveCount(0);
  await person.close();
});
