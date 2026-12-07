import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { addRecipe, DRAFT_SAVED, editorStatus, premium, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// U42 (owner's choices 2026-12-05): viewing a recipe's photos. On a computer a light box over the
// dimmed page, with the photos small in a panel, zoom and Download; on a phone the dark full screen
// with Share, swiping between photos, pinch or double-tap to zoom and a swipe down to close. The
// photo always fits whole when it opens; with one photo there are no arrows, small photos or dots.

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

/** A recipe with these photos, open on its page. */
async function recipeWithPhotos(page: Page, title: string, files: string[]) {
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await addRecipe(page, title);
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  const section = page.getByRole("region", { name: "Photos" });
  await section.locator('input[type="file"][multiple]').setInputFiles(files);
  await expect(section.getByText(`${files.length} of 10`)).toBeVisible({ timeout: 60_000 });
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  // Fennl puts two or more in order once they're on the recipe (D4); that's waited for, so the
  // photos don't change places while the viewer is open.
  const arranging =
    files.length > 1 ? page.waitForResponse((r) => r.url().includes("/api/photos/arrange")) : null;
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await arranging;
  await page.waitForTimeout(300);
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
}

const stage = (viewer: Locator) => viewer.locator("[data-zoom]");
const zoom = (viewer: Locator) => stage(viewer).getAttribute("data-zoom");
/** The photo's box on the screen, rounded. */
const photoBox = async (viewer: Locator) => {
  const box = (await stage(viewer).locator("img").boundingBox())!;
  return {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
};

/** The photo's box once it has stopped moving (it eases into a zoom). */
async function steadyBox(viewer: Locator) {
  let last = await photoBox(viewer);
  for (;;) {
    await viewer.page().waitForTimeout(120);
    const now = await photoBox(viewer);
    if (JSON.stringify(now) === JSON.stringify(last)) return now;
    last = now;
  }
}

/** The photo shown whole: inside the stage on every side. */
async function expectWhole(viewer: Locator) {
  const area = (await stage(viewer).boundingBox())!;
  const photo = await steadyBox(viewer);
  expect(photo.x).toBeGreaterThanOrEqual(Math.floor(area.x));
  expect(photo.y).toBeGreaterThanOrEqual(Math.floor(area.y));
  expect(photo.x + photo.width).toBeLessThanOrEqual(Math.ceil(area.x + area.width));
  expect(photo.y + photo.height).toBeLessThanOrEqual(Math.ceil(area.y + area.height));
}

/** A finger on the photo: pointer events as a touch screen sends them. */
async function touch(viewer: Locator, moves: { id: number; x: number; y: number }[][]) {
  const area = (await stage(viewer).boundingBox())!;
  const cx = area.x + area.width / 2;
  const cy = area.y + area.height / 2;
  await stage(viewer).evaluate(
    (el, { frames, cx, cy }) => {
      const down = new Set<number>();
      const send = (type: string, id: number, x: number, y: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: id,
            pointerType: "touch",
            isPrimary: id === 1,
            clientX: cx + x,
            clientY: cy + y,
            button: type === "pointermove" ? -1 : 0,
          }),
        );
      for (const frame of frames) {
        for (const p of frame) {
          if (!down.has(p.id)) {
            down.add(p.id);
            send("pointerdown", p.id, p.x, p.y);
          } else send("pointermove", p.id, p.x, p.y);
        }
      }
      const last = frames[frames.length - 1] ?? [];
      for (const p of last) send("pointerup", p.id, p.x, p.y);
    },
    { frames: moves, cx, cy },
  );
}

test("On a computer: a light box with the photos beside it, zoom and Download", async ({
  page,
  context,
  baseURL,
}, info) => {
  test.skip(info.project.name === "phone", "The light box is the computer's.");
  test.setTimeout(150_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await recipeWithPhotos(page, "Thai Iced Tea", [
    "test_images/IMG_0019.jpeg",
    "test_images/Image_stew.png",
    "test_images/Image_pho.png",
  ]);
  const opener = page.getByRole("button", { name: "Open the photo of Thai Iced Tea full screen" });
  await opener.click();
  const viewer = page.getByRole("dialog", { name: /^Photo \d of 3: Thai Iced Tea$/ });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByText("1 of 3")).toBeVisible();
  // Fitted, whole, with no download or share words in the way.
  await expect(viewer.getByRole("button", { name: "Fitted" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(viewer.getByRole("button", { name: "Zoom out" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(viewer.getByRole("button", { name: "Share" })).toHaveCount(0);
  await expect(viewer.locator("img[data-photo-quick]")).toHaveCount(0);
  await expectWhole(viewer);
  // Nothing moves once it's open: the photo and the panel stay where they are.
  const settled = await photoBox(viewer);
  const panelTop = await viewer.getByRole("button", { name: "Close" }).boundingBox();
  await page.waitForTimeout(600);
  expect(await photoBox(viewer)).toEqual(settled);
  expect(await viewer.getByRole("button", { name: "Close" }).boundingBox()).toEqual(panelTop);
  await expectAccessible(page);

  // The arrows, the keys and the small photos move between them.
  await viewer.getByRole("button", { name: "Next photo" }).click();
  await expect(viewer.getByText("2 of 3")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByText("3 of 3")).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Photo 3" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByText("1 of 3")).toBeVisible();
  await viewer.getByRole("button", { name: "Photo 2" }).click();
  await expect(viewer.getByText("2 of 3")).toBeVisible();
  await viewer.getByRole("button", { name: "Previous photo" }).click();
  await expect(viewer.getByText("1 of 3")).toBeVisible();
  await expectWhole(viewer);

  // Zoom: the button, the wheel at the pointer, a double-click, and back to fitted.
  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await expect(viewer.getByRole("button", { name: "Zoomed to 150%: fit it" })).toBeVisible();
  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => zoom(viewer)).toBe("2.00");
  // Dragged, it moves with the mouse.
  const area = (await stage(viewer).boundingBox())!;
  const before = await steadyBox(viewer);
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width / 2 + 60, area.y + area.height / 2 + 10, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await photoBox(viewer)).x).toBeGreaterThan(before.x + 40);
  await viewer.getByRole("button", { name: /^Zoomed to 200%/ }).click();
  await expect.poll(() => zoom(viewer)).toBe("1.00");
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => Number(await zoom(viewer))).toBeGreaterThan(1.5);
  await page.keyboard.press("0");
  await expect.poll(() => zoom(viewer)).toBe("1.00");
  await stage(viewer).dblclick();
  await expect.poll(() => zoom(viewer)).toBe("2.00");
  // Another photo starts fitted again.
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByText("2 of 3")).toBeVisible();
  await expect.poll(() => zoom(viewer)).toBe("1.00");

  // Download saves the photo itself, named after the recipe.
  const download = page.waitForEvent("download");
  await viewer.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toMatch(/^Thai Iced Tea 2\.(webp|jpg|png)$/);

  // A click on the dimmed page closes it, and the focus goes back to the photo.
  await page.mouse.click(10, 10);
  await expect(viewer).toHaveCount(0);
  await expect(opener).toBeFocused();

  // One photo: no arrows and no small photos; Escape closes.
  await recipeWithPhotos(page, "Stew", ["test_images/Image_stew.png"]);
  await page.getByRole("button", { name: "Open the photo of Stew full screen" }).click();
  const one = page.getByRole("dialog", { name: /^Photo 1 of 1: Stew$/ });
  await expect(one.getByRole("img", { name: "Stew, photo 1 of 1" })).toBeVisible();
  await expect(one.getByRole("button", { name: "Next photo" })).toHaveCount(0);
  await expect(one.getByRole("list", { name: "Photos" })).toHaveCount(0);
  await expect(one.getByText("1 of 1")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(one).toHaveCount(0);
});

test("On a phone: the dark full screen, swiping, zoom, Share and a swipe down to close", async ({
  page,
  context,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "phone", "The dark full screen is the phone's.");
  test.setTimeout(150_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await recipeWithPhotos(page, "Thai Iced Tea", [
    "test_images/IMG_0019.jpeg",
    "test_images/Image_stew.png",
    "test_images/Image_pho.png",
  ]);
  await page.getByRole("button", { name: "Open the photo of Thai Iced Tea full screen" }).click();
  const viewer = page.getByRole("dialog", { name: /Thai Iced Tea$/ });
  await expect(viewer.getByText("1 of 3")).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Share" })).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Download" })).toHaveCount(0);
  await expect(viewer.getByRole("button", { name: "Next photo" })).toHaveCount(0);
  await expectWhole(viewer);
  await expectAccessible(page);

  // A swipe left moves on, right comes back.
  await touch(viewer, [
    [{ id: 1, x: 100, y: 0 }],
    [{ id: 1, x: 40, y: 4 }],
    [{ id: 1, x: -60, y: 6 }],
  ]);
  await expect(viewer.getByText("2 of 3")).toBeVisible();
  await touch(viewer, [
    [{ id: 1, x: -100, y: 0 }],
    [{ id: 1, x: 0, y: 0 }],
    [{ id: 1, x: 40, y: 0 }],
  ]);
  await expect(viewer.getByText("1 of 3")).toBeVisible();

  // A double-tap zooms in and back; a pinch zooms too.
  await touch(viewer, [[{ id: 1, x: 0, y: 0 }]]);
  await touch(viewer, [[{ id: 1, x: 0, y: 0 }]]);
  await expect.poll(() => zoom(viewer)).toBe("2.50");
  // Zoomed, a swipe moves the photo instead of moving on.
  await touch(viewer, [[{ id: 1, x: 0, y: 0 }], [{ id: 1, x: -80, y: 0 }]]);
  await expect(viewer.getByText("1 of 3")).toBeVisible();
  await page.waitForTimeout(400);
  await touch(viewer, [[{ id: 1, x: 0, y: 0 }]]);
  await touch(viewer, [[{ id: 1, x: 0, y: 0 }]]);
  await expect.poll(() => zoom(viewer)).toBe("1.00");
  await page.waitForTimeout(400);
  await touch(viewer, [
    [
      { id: 1, x: -20, y: 0 },
      { id: 2, x: 20, y: 0 },
    ],
    [
      { id: 1, x: -60, y: 0 },
      { id: 2, x: 60, y: 0 },
    ],
  ]);
  await expect.poll(async () => Number(await zoom(viewer))).toBeGreaterThan(2.5);
  await page.waitForTimeout(400);
  await touch(viewer, [[{ id: 1, x: 0, y: 0 }]]);
  await touch(viewer, [[{ id: 1, x: 0, y: 0 }]]);
  await expect.poll(() => zoom(viewer)).toBe("1.00");

  // Share hands the photo over (a browser that can't share a file downloads it).
  const download = page.waitForEvent("download");
  await viewer.getByRole("button", { name: "Share" }).click();
  expect((await download).suggestedFilename()).toMatch(/^Thai Iced Tea 1\.(webp|jpg|png)$/);

  // A swipe down closes it.
  await page.waitForTimeout(400);
  await touch(viewer, [
    [{ id: 1, x: 0, y: -50 }],
    [{ id: 1, x: 0, y: 40 }],
    [{ id: 1, x: 4, y: 120 }],
  ]);
  await expect(viewer).toHaveCount(0);
});
