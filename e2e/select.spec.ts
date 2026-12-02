import { expect, test, type Page } from "@playwright/test";
import { recipeCard, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// U31 (owner's choices 2026-12-01): Select, just left of Filters (on a phone at the end of the
// count line), shows a tick box on each recipe; its options open right there: Select all,
// Select none, Print, Change category and Trash. On a computer they open to Select's left,
// nearest first, so Select never moves, and Select itself closes them (U36, 2026-12-02); a phone's
// line ends with Close. Nothing on the page moves as Select opens or a recipe is ticked (U29).

/** Where the first card starts, from the top of the page. */
const firstCardTop = (page: Page) =>
  page
    .locator("#recipe-results li")
    .first()
    .evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY));

async function samples(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /sample recipes to try/ }).click();
  await expect(recipeCard(page, "Buttermilk Pancakes")).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
}

const box = (page: Page, title: string) => page.getByRole("checkbox", { name: title });

test("choose recipes, change their category, move them to Trash with Undo, and close", async ({
  page,
  context,
  baseURL,
}, info) => {
  await useOwnAccount(context, baseURL!);
  await samples(page);
  // Select is no longer in ⋯.
  await page.getByRole("button", { name: "More actions" }).click();
  await expect(
    page.getByRole("list", { name: "More actions" }).getByRole("button", { name: /Select/ }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  const top = await firstCardTop(page);
  const phone = info.project.name.includes("phone");
  const select = page.getByRole("button", { name: "Select", exact: true });
  const selectBefore = await select.boundingBox();
  await select.click();
  const actions = page.getByRole("group", { name: "Selected recipes" });
  // Lit while choosing on a computer; a phone's line holds the options instead, Close among them.
  if (!phone) {
    await expect(select).toHaveAttribute("aria-pressed", "true");
    // Select stays where it was; its options open to its left, nearest first, with no Close.
    // (To a twentieth of a pixel: the row is laid out again, a sixtieth of a pixel either way.)
    const selectAfter = (await select.boundingBox())!;
    for (const side of ["x", "y", "width", "height"] as const) {
      expect(selectAfter[side], `Select doesn't move (${side})`).toBeCloseTo(
        selectBefore![side],
        1,
      );
    }
    const right = (name: string) =>
      actions
        .getByRole("button", { name, exact: true })
        .evaluate((el) => el.getBoundingClientRect().right);
    const lefts = [
      await right("Select all"),
      await right("Select none"),
      await right("Print"),
      await right("Change category"),
      await right("Trash"),
    ];
    expect(lefts[0]!).toBeLessThanOrEqual(selectBefore!.x);
    expect(
      [...lefts].sort((a, b) => b - a),
      "nearest first, leftward",
    ).toEqual(lefts);
    await expect(actions.getByRole("button", { name: "Close" })).toHaveCount(0);
  }
  // The actions wait, greyed out, until a recipe is ticked.
  for (const name of ["Print", "Change category", "Trash", /^(Select none|None)$/]) {
    await expect(actions.getByRole("button", { name })).toBeDisabled();
  }
  await box(page, "Green Chile Stew").check();
  await box(page, "Buttermilk Pancakes").check();
  await expect(actions.getByRole("button", { name: "Trash" })).toBeEnabled();
  expect(await firstCardTop(page), "the recipes don't move as Select opens").toBe(top);

  // Change category: one list, ticked, dashed or empty; a tap adds both, another takes them out.
  await actions.getByRole("button", { name: "Change category" }).click();
  const soups = page.getByRole("checkbox", { name: "Soups" });
  await expect(soups).toHaveAttribute("aria-checked", "mixed");
  await soups.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Added 1 recipe to Soups." }),
  ).toBeVisible();
  await expect(soups).toBeChecked();
  // On a computer what was done and its Undo sit in the count line (U36): nothing moves.
  if (!phone) expect(await firstCardTop(page), "the recipes don't move for Undo").toBe(top);
  await soups.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Took 2 recipes out of Soups." }),
  ).toBeVisible();
  await expect(soups).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(soups).toHaveCount(0);

  // Trash: at once, with Undo.
  await actions.getByRole("button", { name: "Trash" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Moved 2 recipes to Trash." }),
  ).toBeVisible();
  await expect(recipeCard(page, "Green Chile Stew")).toHaveCount(0);
  await expect(actions.getByRole("button", { name: "Trash" })).toBeDisabled();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(recipeCard(page, "Green Chile Stew")).toBeVisible();

  // Select all and none, then close: Select again on a computer, Close on a phone.
  await actions.getByRole("button", { name: /^(Select all|All)$/ }).click();
  await expect(box(page, "Lemon Olive Oil Cake")).toBeChecked();
  await actions.getByRole("button", { name: /^(Select none|None)$/ }).click();
  await expect(box(page, "Lemon Olive Oil Cake")).not.toBeChecked();
  const beforeClose = await firstCardTop(page);
  if (phone) await actions.getByRole("button", { name: "Close" }).click();
  else await select.click();
  await expect(page.getByRole("checkbox", { name: "Lemon Olive Oil Cake" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Lemon Olive Oil Cake/ })).toBeVisible();
  expect(await firstCardTop(page), "the recipes don't move as Select closes").toBe(beforeClose);

  // Escape closes it too.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await expect(actions).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actions).toHaveCount(0);
});

test("print the recipes chosen", async ({ page, context, baseURL }) => {
  await useOwnAccount(context, baseURL!);
  await samples(page);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await box(page, "Green Chile Stew").check();
  await page
    .getByRole("group", { name: "Selected recipes" })
    .getByRole("button", { name: "Print" })
    .click();
  await expect(page).toHaveURL(/\/print/);
  await expect(page.getByText("Green Chile Stew").first()).toBeVisible();
});
