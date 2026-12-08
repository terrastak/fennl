import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { premium, syncStatus } from "./recipes";
import { showFolded, useOwnAccount } from "./support";

// Phase E15: recipe text pasted into the Import page. Clearly laid out text is read without the
// AI (so Free can use it); anything else is read by the AI (the local test server's stand-in) on
// Premium. The pasted text is shown beside the draft, and a web address on its own is turned away.
// LAID_OUT has a line above its ingredients Fennl takes as the description without being sure,
// so it waits for review rather than saving by itself (U55 part 2).

const LAID_OUT = `Grandma's Banana Bread

A family favourite.
Serves 8
Prep time: 15 minutes

Ingredients
3 ripe bananas
1/2 cup butter, melted
3/4 cup sugar
2 cups flour

Directions
Mash the bananas and stir in the butter and sugar.
Fold in the flour and bake at 350°F for 60 minutes.`;

const MESSY = `Hi! Here's the cookie thing I told you about. Mix a cup of butter with half a cup of
powdered sugar, work in two cups of flour, roll into balls and bake 15 minutes at 350. Aunt June`;

async function paste(page: Page, text: string) {
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  // "Paste a recipe" opens the box (U23, owner's choice 2026-11-07; U55).
  await page.getByRole("button", { name: /^Paste a recipe/ }).click();
  await expect(page.getByLabel("Recipe text")).toBeFocused();
  await page.getByLabel("Recipe text").fill(text);
  await page.getByRole("button", { name: "Read this recipe" }).click();
}

/** The draft the pasted text became, from its row under Just now (U55). */
async function review(page: Page) {
  await page
    .getByRole("region", { name: "From copied text" })
    .getByRole("link", { name: "Review" })
    .click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/import\/[0-9a-f-]{36}$/);
}

test("Free: laid out text is read without AI, reviewed beside the pasted text, and saved", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await paste(page, LAID_OUT);
  await review(page);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Grandma's Banana Bread");
  await expect(page.getByRole("textbox", { name: "Ingredients" })).toHaveValue(/3 ripe bananas/);
  // What to check it against says where it came from (U23, owner's choice 2026-11-07).
  await expect(page.getByText(/^Check it against the text, fix/)).toBeVisible();

  const source = page.getByRole("region", { name: "The pasted text" });
  await showFolded(
    source.getByRole("button", { name: "Show the pasted text" }),
    source.getByLabel("The text you pasted"),
  );
  await expect(source.getByLabel("The text you pasted")).toContainText("Serves 8");
  await expect(source).toContainText("only until you save the recipe or discard it");
  // "Read again" is for AI reads only.
  await expect(page.getByRole("region", { name: "Not quite right?" })).toHaveCount(0);

  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  await page.getByRole("button", { name: "Save recipe" }).first().click();
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Grandma's Banana Bread" }),
  ).toBeVisible();
});

test("Free: text that needs AI is told it's part of Premium", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await paste(page, MESSY);
  const row = page.getByRole("region", { name: "From copied text" });
  await expect(row.getByRole("alert")).toContainText("would need reading with AI");
  await expect(row.getByRole("alert")).toContainText("Premium");
  await expect(page).toHaveURL(/\/import$/);
});

test("Premium: messy text is read with AI, then reviewed, with Read again for the text", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(90_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await paste(page, MESSY);
  await review(page);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Sugar Butter Balls");
  await expect(page.getByRole("region", { name: "Not quite right?" })).toContainText(
    "Fennl can read the text again",
  );
});

test("a web address on its own is never fetched: its row says how to import it", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await paste(page, "https://example.com/recipes/banana-bread");
  const row = page.getByRole("region", { name: "From a link" });
  await expect(row).toContainText("Open the page and click Fennl’s button in your browser.");
  await expect(row.getByRole("link", { name: "Open the page" })).toHaveAttribute(
    "href",
    "https://example.com/recipes/banana-bread",
  );
  await expect(page).toHaveURL(/\/import$/);
});

test("the paste box opens from its button, and Cancel or Escape closes it", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  const open = page.getByRole("button", { name: /^Paste a recipe/ });
  await expect(page.getByLabel("Recipe text")).toHaveCount(0);
  await expect(open).toHaveAttribute("aria-expanded", "false");

  // Cancel closes it, forgets what was typed and gives the focus back to the button.
  await open.click();
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await page.getByLabel("Recipe text").fill("Half a recipe");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Recipe text")).toHaveCount(0);
  await expect(open).toBeFocused();

  // Escape too; opened again, the box is empty.
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Recipe text")).toBeFocused();
  await expect(page.getByLabel("Recipe text")).toHaveValue("");
  await page.keyboard.type("Another");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Recipe text")).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("Free: laid out text with nothing to check saves by itself, and Undo removes it", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  // Without the line Fennl isn't sure of, the recipe saves by itself (U55 part 2).
  await paste(page, LAID_OUT.replace("A family favourite.\n", ""));
  const row = page.getByRole("region", { name: "From copied text" });
  await expect(row).toContainText("Saved Grandma's Banana Bread.", { timeout: 30_000 });
  await expect(page.getByRole("region", { name: "Waiting for review" })).toHaveCount(0);
  await row.getByRole("button", { name: "Undo: remove Grandma's Banana Bread" }).click();
  await expect(row).toContainText("Removed Grandma's Banana Bread.");
  // Gone completely: not in the recipe box, and not in Trash.
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await expect(page.getByRole("link", { name: /Grandma's Banana Bread/ })).toHaveCount(0);
  await page.goto("/trash");
  await expect(page.getByText("Grandma's Banana Bread")).toHaveCount(0);
});
