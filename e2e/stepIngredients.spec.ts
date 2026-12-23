import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { DRAFT_SAVED, editorStatus, linkKey, quickScale, selectWords } from "./recipes";
import { useOwnAccount } from "./support";

// U16 (owner's choices 2026-11-04): each step's number opens the ingredients it uses, in a plain
// list under the step. All closed when the recipe opens.

async function noAccessibilityProblems(page: Page) {
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const INGREDIENTS = [
  "1 cup all-purpose flour",
  "⅓ cup cocoa powder",
  "½ teaspoon salt",
  "3 large eggs",
  "1 cup sugar, divided",
  "½ cup butter, melted, divided",
  "2 teaspoons vanilla",
  "1 cup grated cheddar",
  "½ cup grated Parmesan",
];

const METHOD = [
  "Whisk the flour, cocoa and salt together in a bowl.",
  "Beat the eggs with ¾ cup of the sugar until pale and thick, about 3 minutes.",
  "Stir in ⅓ cup of the melted butter and the vanilla, then fold in the flour mixture.",
  "Brush the pan with a little of the butter, spread in the batter and sprinkle with the remaining sugar and the cheese. Bake 25 minutes.",
  "Brush the top with the rest of the butter.",
  "Leave to cool.",
];

async function addCocoaSquares(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Cocoa Squares");
  await page.getByRole("textbox", { name: "Ingredients" }).fill(INGREDIENTS.join("\n"));
  await page.getByRole("textbox", { name: "Directions" }).fill(METHOD.join("\n"));
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
}

test("Each step's number opens the ingredients it uses", async ({
  page,
  context,
  baseURL,
  isMobile,
}) => {
  await useOwnAccount(context, baseURL!);
  await addCocoaSquares(page);

  const method = page.getByRole("region", { name: "Directions" });
  const number = (n: number) => method.getByRole("button", { name: `Ingredients for step ${n}` });
  const list = (n: number) => page.locator(`#step-${n}`).getByRole("list");
  // A computer with a mouse says "Click" (U23, owner's choice 2026-11-06); a phone says "Tap".
  await expect(method).toContainText(
    `${isMobile ? "Tap" : "Click"} a step’s number to see the ingredients it uses.`,
  );

  // All closed when the recipe opens; a step with nothing found has no button.
  for (const n of [1, 2, 3, 4, 5]) {
    await expect(number(n)).toHaveAttribute("aria-expanded", "false");
  }
  await expect(number(6)).toHaveCount(0);
  await expect(page.locator("#step-6")).toContainText("6");
  await expect(list(1)).toHaveCount(0);

  // Opened and closed by the number.
  await number(1).click();
  await expect(number(1)).toHaveAttribute("aria-expanded", "true");
  await expect(list(1).getByRole("listitem")).toHaveText([
    "1 cup all-purpose flour",
    "⅓ cup cocoa powder",
    "½ teaspoon salt",
  ]);
  await number(1).click();
  await expect(number(1)).toHaveAttribute("aria-expanded", "false");
  await expect(list(1)).toHaveCount(0);

  // And from the keyboard: the step's own amount of a divided line.
  await number(2).focus();
  await page.keyboard.press("Enter");
  await expect(list(2).getByRole("listitem")).toHaveText(["3 large eggs", "¾ cup sugar"]);
  await page.keyboard.press(" ");
  await expect(number(2)).toHaveAttribute("aria-expanded", "false");

  // Under (U70): every step's list always there, its number no longer a button.
  const choice = method.getByRole("group", { name: "Ingredients in steps" });
  const pick = (name: string) => choice.getByRole("button", { name, exact: true });
  await expect(pick("Off")).toHaveAttribute("aria-pressed", "true");
  await pick("Under").click();
  for (const n of [1, 2, 3, 4, 5]) {
    await expect(list(n)).toBeVisible();
    await expect(number(n)).toHaveCount(0);
  }
  await expect(method).not.toContainText("step’s number");
  await expect(list(4)).toContainText("The remaining ¼ cup sugar");
  await expect(list(4)).toContainText("A little of the butter");
  const cheese = list(4).getByRole("listitem").filter({ hasText: "Cheese" });
  await expect(cheese).toContainText("Not sure which: cheddar or Parmesan");
  await expect(list(5)).toContainText("Some of the ½ cup butter");
  await expect(list(5)).toContainText("Not sure how much: the recipe doesn’t say");
  await expect(list(3)).toContainText("The flour mixture from step 1");
  // A share keeps how it's prepared, never "divided".
  await expect(list(3).getByRole("listitem").first()).toHaveText("⅓ cup butter, melted");
  await noAccessibilityProblems(page);

  // "from step 1" goes back to step 1 and marks it, as a timer's View step does.
  await list(3).getByRole("button", { name: "from step 1" }).click();
  await expect(page.locator("#step-1")).toHaveAttribute("data-flash", "");
  await expect(page.locator("#step-1")).toBeFocused();
  await expect(page.locator("#step-1")).toBeInViewport();
  // Only for now: a tap in a step's words doesn't move focus to the whole step.
  await page.locator("#step-2").getByText("Beat the eggs").click();
  await expect(page.locator("#step-1")).not.toHaveAttribute("tabindex");
  await expect(page.locator("#step-2")).not.toBeFocused();

  await pick("Off").click();
  for (const n of [1, 2, 3, 4, 5]) {
    await expect(number(n)).toHaveAttribute("aria-expanded", "false");
  }

  // Doubled: the list's amounts change with the page's, highlighted like them.
  await quickScale(page, "2×");
  await number(1).click();
  await expect(list(1).locator("mark")).toHaveText(["2 cups", "⅔ cup", "1 teaspoon"]);
  await number(4).click();
  await expect(list(4)).toContainText("The remaining ½ cup sugar");
  await expect(list(4).locator("mark")).toHaveText(["½ cup"]);
  await noAccessibilityProblems(page);

  // Not remembered: opened again, all closed.
  await page.reload();
  await expect(number(1)).toHaveAttribute("aria-expanded", "false");
  await expect(number(4)).toHaveAttribute("aria-expanded", "false");
});

test("A step's amounts in its text, on the page, in cook mode and printed", async ({
  page,
  context,
  baseURL,
  isMobile,
}) => {
  await useOwnAccount(context, baseURL!);
  await addCocoaSquares(page);
  const method = page.getByRole("region", { name: "Directions" });
  const choice = method.getByRole("group", { name: "Ingredients in steps" });
  const pick = (name: string) => choice.getByRole("button", { name, exact: true });

  // In the text: each amount once, after its name, and nothing where the step says it already.
  await pick("In the text").click();
  await expect(page.locator("#step-1")).toContainText(
    "Whisk the flour (1 cup), cocoa (⅓ cup) and salt (½ teaspoon) together in a bowl.",
  );
  await expect(page.locator("#step-2")).toContainText(
    "Beat the eggs (3 large) with ¾ cup of the sugar until pale and thick, about",
  );
  await expect(page.locator("#step-3")).toContainText(
    "Stir in ⅓ cup of the melted butter and the vanilla (2 teaspoons), then fold in the flour mixture.",
  );
  await expect(page.locator("#step-4")).toContainText(
    "the remaining sugar (¼ cup) and the cheese.",
  );
  await expect(page.locator("#step-4")).toContainText(
    "Also: cheese (not sure which: cheddar or Parmesan)",
  );
  await noAccessibilityProblems(page);
  await quickScale(page, "2×");
  await expect(page.locator("#step-1").locator("mark")).toHaveText([
    "(2 cups)",
    "(⅔ cup)",
    "(1 teaspoon)",
  ]);
  await quickScale(page, "As written");

  // Kept with the account: the same after a reload, in cook mode, and when printing, where it
  // can be chosen apart.
  await expect(async () => {
    const session = await page.request.get("/api/auth/get-session");
    expect(await session.text()).toContain('"stepIngredients":"text"');
  }).toPass();
  await page.evaluate(() => localStorage.removeItem("fennl:step-ingredients"));
  await page.reload();
  await expect(pick("In the text")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#step-1")).toContainText("flour (1 cup)");
  const recipe = page.url();
  await page.goto(`${recipe}/cook`);
  if (isMobile) await page.getByRole("button", { name: "Start · Step 1 of 6" }).click();
  await expect(page.getByRole("main")).toContainText("Whisk the flour (1 cup), cocoa (⅓ cup)");
  await expect(page.getByRole("main")).not.toContainText("Uses ");
  await page.goto(recipe);
  await page.getByRole("link", { name: "Print" }).click();
  const printed = page.getByRole("article");
  await expect(printed).toContainText("Whisk the flour (1 cup), cocoa (⅓ cup)");
  if (isMobile) await page.getByText("Change what’s printed").click();
  await page.getByRole("radio", { name: "Under each step" }).check();
  await expect(printed).not.toContainText("flour (1 cup)");
  await expect(printed.getByRole("listitem").filter({ hasText: "Stir in" })).toContainText(
    "The flour mixture from step 1",
  );
  await page.goto(recipe);
  await expect(pick("In the text")).toHaveAttribute("aria-pressed", "true");
});

test("A linked recipe shown in place has its own steps' ingredients", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  const ingredientsBox = page.getByRole("textbox", { name: "Ingredients" });

  // The sauce, as its own recipe, with a mixture made in its step 1.
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Lime Crema");
  await ingredientsBox.fill("½ cup sour cream\n2 tablespoons lime juice\n¼ teaspoon salt");
  await page
    .getByRole("textbox", { name: "Directions" })
    .fill(
      "Whisk the sour cream and lime juice.\nStir the salt into the sour cream mixture.\nChill.",
    );
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.getByRole("link", { name: "← All recipes" }).click();

  // The tacos use it, and have a step 1 of their own.
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Fish Tacos");
  await page
    .getByRole("textbox", { name: "Directions" })
    .fill("Warm the tortillas.\nAdd the crema.");
  await ingredientsBox.fill("8 corn tortillas\n½ cup lime crema");
  await selectWords(ingredientsBox, "lime crema", -1);
  await linkKey(page);
  await page
    .getByRole("list", { name: "Recipes to link" })
    .getByRole("button", { name: "Lime Crema" })
    .click();
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();

  const ingredients = page.getByRole("region", { name: "Ingredients" });
  await ingredients.getByRole("button", { name: "Show Lime Crema" }).click();
  const sauce = ingredients.getByRole("region", { name: "Lime Crema" });
  const sauceStep = (n: number) => sauce.locator(`li[id$="-step-${n}"]`);

  await expect(sauce.getByRole("button", { name: "Ingredients for step 3" })).toHaveCount(0);
  await sauce.getByRole("button", { name: "Ingredients for step 2" }).click();
  const list = sauceStep(2).getByRole("list");
  await expect(list.getByRole("listitem")).toHaveText([
    "¼ teaspoon salt",
    "The sour cream mixture from step 1",
  ]);
  await noAccessibilityProblems(page);

  // "from step 1" is the linked recipe's step 1, not the page's own.
  await list.getByRole("button", { name: "from step 1" }).click();
  await expect(sauceStep(1)).toHaveAttribute("data-flash", "");
  await expect(sauceStep(1)).toBeFocused();
  await expect(page.locator("#step-1")).not.toHaveAttribute("data-flash");
});
