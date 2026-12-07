import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  addRecipe,
  DRAFT_SAVED,
  editorStatus,
  premium,
  recipeCard,
  signInElsewhere,
  syncStatus,
} from "./recipes";
import { useOwnAccount } from "./support";

// Phase D2: photos on recipes. Added in the editor (prepared on the device, uploaded, then
// synced), shown on the recipe page and in the list, and on the household's other devices.

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const photos = (page: Page) => page.getByRole("list", { name: "Photos, the first is the cover" });

test("Premium: add photos, choose the cover, and see them everywhere", async ({
  page,
  context,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(120_000);
  const email = await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await addRecipe(page, "Shakshuka");
  await page.getByRole("link", { name: /Shakshuka/ }).click();
  await page.getByRole("link", { name: "Edit recipe" }).click();

  const section = page.getByRole("region", { name: "Photos" });
  await expect(section).toBeVisible();
  // Phones get the camera button too; computers get one button and dropping files.
  if (testInfo.project.name === "phone") {
    await expect(section.getByText("Take photo")).toBeVisible();
    await expect(section.getByText("Choose photos")).toBeVisible();
  } else {
    await expect(section.getByText("Take photo")).toHaveCount(0);
    await expect(section.getByText("Add photos")).toBeVisible();
    await expect(section.getByText("Or drop photos here.")).toBeVisible();
  }
  await expectAccessible(page);

  await section
    .locator('input[type="file"][multiple]')
    .setInputFiles(["test_images/Image_shakshuka.png", "test_images/Image_stew.png"]);
  await expect(photos(page).locator("li[data-hash]")).toHaveCount(2, { timeout: 60_000 });
  await expect(section.getByText("2 of 10")).toBeVisible();
  await expect(photos(page).locator("li[data-hash]").first().getByText("Cover")).toBeVisible();

  // The second becomes the cover; removing it can be undone. On a laptop (U52) from the flyout
  // that opens on the photo the pointer rests on, and the bin on its corner; on a phone from the
  // buttons under it, or the viewer a tap opens.
  const laptop = testInfo.project.name !== "phone";
  const hashes = () =>
    photos(page)
      .locator("li[data-hash]")
      .evaluateAll((items) => items.map((li) => li.getAttribute("data-hash")));
  const [a, b] = await hashes();
  if (laptop) {
    await photos(page).locator("[data-tile]").nth(1).hover();
    const flyout = page.getByRole("dialog", { name: "Photo 2 of 2" });
    await expect(flyout.getByRole("img", { name: "Photo 2" })).toBeVisible();
    await flyout.getByRole("button", { name: "Make cover" }).click();
    await expect(flyout).toHaveCount(0);
  } else {
    await section.getByRole("button", { name: "View photo 2 larger" }).click();
    const viewer = page.getByRole("dialog");
    await viewer.getByRole("button", { name: "Make cover" }).click();
    await expect(viewer.getByRole("button", { name: "The cover" })).toBeDisabled();
    await viewer.getByRole("button", { name: "Close" }).click();
  }
  await expect.poll(hashes).toEqual([b, a]);
  if (laptop) {
    await photos(page).locator("[data-tile]").nth(1).hover();
    await section.getByRole("button", { name: "Delete photo 2" }).click();
  } else await section.getByRole("button", { name: "Remove photo 2" }).click();
  await expect(photos(page).locator("li[data-hash]")).toHaveCount(1);
  await section.getByRole("button", { name: "Undo" }).click();
  await expect(photos(page).locator("li[data-hash]")).toHaveCount(2);
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  await expectAccessible(page);

  // The recipe page: the cover, and the full-screen viewer.
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Shakshuka" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Shakshuka", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Open the photo of Shakshuka full screen" }).click();
  const viewer = page.getByRole("dialog");
  await expect(viewer.getByText("1 of 2")).toBeVisible();
  // The arrow keys move on, on a phone as on a computer (U42: e2e/photoViewer.spec.ts).
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByText("2 of 2")).toBeVisible();
  await expect(viewer.getByRole("img", { name: "Shakshuka, photo 2 of 2" })).toBeVisible();
  await expectAccessible(page);
  await viewer.getByRole("button", { name: "Close" }).click();
  await expect(viewer).toHaveCount(0);
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // The list shows the cover.
  await page.getByRole("link", { name: "← All recipes" }).click();
  await expect(recipeCard(page, "Shakshuka").locator("img")).toBeVisible();

  // Plan and usage shows the photos against the Family's allowance (phase D3), and the export
  // includes them, or can leave them out.
  await page.goto("/settings/plan");
  const storage = page.getByRole("region", { name: "Usage and limits" });
  await expect(storage.getByRole("meter", { name: "Photos" })).toHaveAttribute(
    "aria-valuetext",
    /^[\d.]+ (bytes|KB|MB) of 5 GB of photos$/,
  );
  await expectAccessible(page);
  await page.goto("/settings/export");
  await expect(page.getByRole("link", { name: "Without photos" })).toBeVisible();
  await expectAccessible(page);

  // Another device of the same account gets the photos too.
  const phone = await signInElsewhere(browser, baseURL!, email);
  await expect(recipeCard(phone, "Shakshuka").locator("img")).toBeVisible({ timeout: 30_000 });
  await phone.getByRole("link", { name: /Shakshuka/ }).click();
  await expect(phone.getByRole("img", { name: "Shakshuka", exact: true })).toBeVisible();
  await phone.context().close();
});

test("Premium: Fennl arranges the photos, until someone moves one", async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  // Phase D4. The local test server's stand-in AI takes the last photo for the finished dish.
  test.setTimeout(120_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await addRecipe(page, "Pho");
  await page.getByRole("link", { name: /Pho/ }).click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  const section = page.getByRole("region", { name: "Photos" });
  const input = section.locator('input[type="file"][multiple]');
  const order = () =>
    photos(page)
      .locator("li[data-hash]")
      .evaluateAll((items) => items.map((li) => li.getAttribute("data-hash")));

  await input.setInputFiles("test_images/Image_pho.png");
  await expect(photos(page).locator("li[data-hash]")).toHaveCount(1, { timeout: 60_000 });
  const [first] = await order();
  await input.setInputFiles("test_images/Image_phos.png");
  await expect(photos(page).locator("li[data-hash]")).toHaveCount(2, { timeout: 60_000 });
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  // Fennl puts them in order once Done has put them on the recipe (U27 part 3).
  const arranging = page.waitForResponse((r) => r.url().includes("/api/photos/arrange"));
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Pho" })).toBeVisible();
  await arranging;
  await page.getByRole("link", { name: "Edit recipe" }).click();
  // The new photo is the finished dish, so it becomes the cover. The editor says so on a phone;
  // on a laptop it doesn't (U27, fewer words).
  const laptop = testInfo.project.name !== "phone";
  const arranged = section.getByText("Arranged by Fennl.");
  await expect.poll(order, { timeout: 30_000 }).toEqual([expect.not.stringMatching(first!), first]);
  if (!laptop) await expect(arranged).toBeVisible();
  await expectAccessible(page);

  // Moved by hand: the order is the person's from then on. On a laptop, ← on a focused photo.
  if (laptop) {
    await section.getByRole("group", { name: "Photo 2 of 2" }).focus();
    await page.keyboard.press("ArrowLeft");
  } else await section.getByRole("button", { name: "Move photo 2 earlier" }).click();
  await expect.poll(order).toEqual([first, expect.any(String)]);
  await expect(arranged).toHaveCount(0);
  await input.setInputFiles("test_images/Image_stew.png");
  await expect(section.getByText("3 of 10")).toBeVisible({ timeout: 60_000 });
  await expect(photos(page).locator("li[data-hash]")).toHaveCount(3);
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await expect(section.getByText("3 of 10")).toBeVisible();
  expect((await order())[0]).toBe(first);
  await expect(arranged).toHaveCount(0);
});

test("Premium, on a laptop: every photo, dragged into place, with a flyout and a bin", async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  // U52 (owner's choices 2026-12-07).
  test.skip(testInfo.project.name === "phone", "The laptop's.");
  test.setTimeout(120_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await addRecipe(page, "Ramen");
  await page.getByRole("link", { name: /Ramen/ }).click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  const section = page.getByRole("region", { name: "Photos" });
  // Kept in the draft in the order added; Fennl arranges them only after Done (U27 part 3).
  await section
    .locator('input[type="file"][multiple]')
    .setInputFiles([
      "test_images/Image_pho.png",
      "test_images/Image_stew.png",
      "test_images/Image_shakshuka.png",
    ]);
  await expect(section.getByText("3 of 10")).toBeVisible({ timeout: 60_000 });
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  // Three photos and Add photos are two rows (U54): closed, only the first row shows; the pointer
  // in the photo area opens every photo over the recipe, Cover on the first, Add photos last, and
  // how to change the order, and nothing below moves. It closes once the pointer leaves.
  const items = photos(page).locator("li[data-hash]");
  const hint = section.getByText("Drag to change the order. The first photo is the cover.");
  const add = photos(page).getByText("Add photos");
  const ingredients = page.getByRole("textbox", { name: "Ingredients" });
  await page.mouse.move(5, 5);
  await expect(items).toHaveCount(3);
  await expect(add).toBeHidden();
  await expect(hint).toBeHidden();
  const below = await ingredients.boundingBox();
  await items.first().hover();
  await expect(items.first().getByText("Cover")).toBeVisible();
  await expect(add).toBeVisible();
  await expect(hint).toBeVisible();
  expect(await ingredients.boundingBox()).toEqual(below);
  await expectAccessible(page);
  await page.mouse.move(5, 5);
  await expect(add).toBeHidden();
  const order = () => items.evaluateAll((li) => li.map((el) => el.getAttribute("data-hash")));
  const [a, b, c] = await order();

  // With the keyboard: → on a focused photo moves it a place later; screen readers hear it. Its
  // flyout opens at once, and Escape closes it.
  const tile = section.getByRole("group", { name: "Photo 1 of 3, the cover" });
  await tile.focus();
  await expect(page.getByRole("dialog", { name: "Photo 1 of 3" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Photo 1 of 3" })).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect.poll(order).toEqual([b, a, c]);
  await expect(section.getByRole("group", { name: "Photo 2 of 3" })).toBeFocused();
  await expect(section.getByRole("status").last()).toHaveText("Moved photo 1 to place 2.");

  // Dragged with the mouse: photo 3 to the first place, the cover.
  const from = (await section.locator("[data-tile]").nth(2).boundingBox())!;
  const to = (await section.locator("[data-tile]").nth(0).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 - 20, from.y + from.height / 2, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await expect(section.getByRole("status").last()).toHaveText("Moving photo 3 to place 1.");
  await page.mouse.up();
  await expect.poll(order).toEqual([c, b, a]);

  // The pointer resting on a photo: the flyout beside it, the whole photo, Make cover and Delete;
  // nothing on the page moves.
  const before = await section.boundingBox();
  await section.locator("[data-tile]").nth(2).hover();
  const flyout = page.getByRole("dialog", { name: "Photo 3 of 3" });
  await expect(flyout).toBeVisible();
  expect(await section.boundingBox()).toEqual(before);
  // On its way to the flyout the pointer can cross another photo: the flyout stays this one's
  // (owner's report 2026-12-07); it moves only once the pointer rests on another.
  const fly = (await flyout.boundingBox())!;
  const other = (await section.locator("[data-tile]").nth(1).boundingBox())!;
  // Moving over it for longer than the wait, never still: it never opens (a timed behaviour).
  for (let i = 0; i < 10; i++) {
    await page.mouse.move(other.x + 10 + i * 8, other.y + other.height / 2);
    await page.waitForTimeout(60);
  }
  await expect(flyout).toBeVisible();
  await page.mouse.move(fly.x + fly.width / 2, fly.y + 40, { steps: 4 });
  await expect(flyout).toBeVisible();
  await flyout.getByRole("button", { name: "Make cover" }).click();
  await expect.poll(order).toEqual([a, c, b]);
  // The bin: at once, with Undo.
  await section.locator("[data-tile]").nth(1).hover();
  await section.getByRole("button", { name: "Delete photo 2" }).click();
  await expect(items).toHaveCount(2);
  await section.getByRole("button", { name: "Undo" }).click();
  await expect.poll(order).toEqual([a, c, b]);
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);

  // A fourth photo, dropped on the closed area: closed, the third says how many more there are.
  await page.mouse.move(5, 5);
  await expect(add).toBeHidden();
  await section.locator('input[type="file"][multiple]').setInputFiles("test_images/Image_feta.png");
  await expect(section.getByText("4 of 10")).toBeVisible({ timeout: 60_000 });
  await expect(section.getByText(/^\+2\s*more$/)).toBeVisible();
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
});

test(
  "Free: photos are a Premium feature",
  { tag: "@desktopOnly" },
  async ({ page, context, baseURL }) => {
    await useOwnAccount(context, baseURL!);
    await page.goto("/");
    await expect(syncStatus(page)).toHaveText("Saved to cloud");
    await addRecipe(page, "Toast");
    await page.getByRole("link", { name: /Toast/ }).click();
    await page.getByRole("link", { name: "Edit recipe" }).click();
    const section = page.getByRole("region", { name: "Photos" });
    await expect(section.getByText("Photos are a Premium feature.")).toBeVisible();
    await expect(section.locator('input[type="file"]')).toHaveCount(0);
    await expectAccessible(page);
  },
);
