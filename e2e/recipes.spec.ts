import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { RECIPE_SCHEMA_VERSION } from "../shared/recipe";
import { addRecipe, expectBoxText, recipeCard, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// Phase C5: the recipe list and the recipe page.

async function noAccessibilityProblems(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

async function addSamples(page: Page) {
  await page.getByRole("button", { name: /sample recipes to try/ }).click();
  await expect(recipeCard(page, "Lemon Olive Oil Cake")).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
}

/** The recipe cards' links, in the order shown. */
const cardTitles = (page: Page) =>
  page.getByRole("region", { name: /^\d+ recipes?$/ }).getByRole("link");

test(
  "An empty recipe box invites you in, and sample recipes fill it",
  { tag: "@desktopOnly" },
  async ({ page, context, baseURL }) => {
    await useOwnAccount(context, baseURL!);
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Your recipe box is empty, for now" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Add recipe" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Import" }).first()).toBeVisible();
    await noAccessibilityProblems(page);

    await addSamples(page);
    await expect(cardTitles(page)).toHaveCount(4);
    // Alphabetical at first, with the time and then the categories on each card (U17).
    await expect(cardTitles(page).first()).toContainText("Black Bean Tacos with Lime Crema");
    await expect(recipeCard(page, "Green Chile Stew")).toContainText("2 hr 5 minMexican, Soups");
    await expect(recipeCard(page, "Lemon Olive Oil Cake")).toContainText("Desserts › Cakes");
    await noAccessibilityProblems(page);

    // A newer recipe comes first when sorted by newest.
    await addRecipe(page, "Zucchini Bread");
    // No outline left once the order is chosen with the mouse, and a key brings the keyboard's ring
    // back; filled like ⋯ while its list is open (owner's choices 2026-12-04).
    const sort = page.getByLabel("Sort by");
    const look = () =>
      sort.evaluate((el) => {
        const style = getComputedStyle(el);
        return { fill: style.backgroundColor, outline: style.outlineStyle };
      });
    const unfilled = (await look()).fill;
    await sort.focus();
    await sort.dispatchEvent("pointerdown");
    await sort.selectOption("newest");
    await expect(cardTitles(page).first()).toContainText("Zucchini Bread");
    await expect(sort).toBeFocused();
    expect(await look()).toEqual({ fill: unfilled, outline: "none" });
    await page.keyboard.press("Shift");
    expect((await look()).outline).not.toBe("none");
    await sort.click();
    expect((await look()).fill).not.toBe(unfilled);
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.getByLabel("Sort by")).toHaveValue("newest");
  },
);

test("A recipe page shows the whole recipe, and Made it is remembered", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await addSamples(page);

  await page.getByRole("link", { name: /Green Chile Stew/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Green Chile Stew" })).toBeVisible();
  await expect(page).toHaveTitle("Green Chile Stew · Fennl");
  await expect(page.getByText("Nana", { exact: true })).toBeVisible();
  await expect(page.getByText("Prep", { exact: true })).toBeVisible();
  await expect(page.getByText("2 hr 5 min")).toBeVisible();
  // "Serves 6", said once, with the ingredients (owner's choice 2026-10-25).
  await expect(page.getByRole("region", { name: "Ingredients" })).toContainText("Serves 6");
  await expect(page.getByRole("heading", { level: 3, name: "For the stew:" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "2 lb pork shoulder" })).toBeVisible();
  // Five steps, numbered 1 to 5.
  const steps = page.locator("ol li");
  await expect(steps).toHaveCount(5);
  await expect(page.getByRole("list", { name: "Categories" })).toContainText("Mexican");
  await expect(page.getByText("Freezes well for up to three months.")).toBeVisible();
  await expect(page.getByText(/Last made/)).toHaveCount(0);
  await noAccessibilityProblems(page);

  // Last made (owner's choice 2026-12-07): one button saying when, opening the choices.
  await page.getByRole("button", { name: "Not made yet" }).click();
  await page.getByRole("button", { name: "I made it today" }).click();
  await expect(page.getByRole("button", { name: "Last made today" })).toBeFocused();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.reload();
  await page.getByRole("button", { name: "Last made today" }).click();
  await expect(page.getByRole("button", { name: "I made it today" })).toHaveCount(0);
  // Another day, then every date removed at once (owner's request 2026-12-07).
  if (test.info().project.name === "phone") {
    // The phone's own calendar: its ✓ saves the day, with no Save after it (2026-12-12).
    await page.getByLabel("Pick another day").fill("2020-01-02");
  } else {
    await page.getByRole("button", { name: "Pick another day…" }).click();
    await page.getByLabel("The day you made it").fill("2020-01-02");
    await page.getByRole("button", { name: "Save", exact: true }).click();
  }
  await page.getByRole("button", { name: "Last made today" }).click();
  await page.getByRole("button", { name: "Remove all 2 dates" }).click();
  await expect(page.getByRole("button", { name: "Not made yet" })).toBeVisible();

  // Nutrition shows when a recipe has it.
  await page.getByRole("link", { name: "← All recipes" }).click();
  await page.getByRole("link", { name: /Buttermilk Pancakes/ }).click();
  await expect(page.getByRole("heading", { name: "Nutrition per serving" })).toBeVisible();
  await expect(page.getByText("420 kcal")).toBeVisible();
});

test("Notes: the recipe's own first, then each one added, signed and dated", async ({
  page,
  context,
  baseURL,
}, info) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await addSamples(page);
  await page.getByRole("link", { name: /Lemon Olive Oil Cake/ }).click();
  await expect(page.getByText("A favorite", { exact: true })).toHaveCount(0);

  // A rating, favorite and note sent the way another of this person's devices would. (A
  // partner's notes show the same way, signed with their name, once households can share: G1.)
  const recipeId = page.url().split("/").pop()!;
  const deviceId = await page.evaluate(() => localStorage.getItem("fennl:device-id"));
  const res = await context.request.post("/api/sync/push", {
    headers: { origin: baseURL! },
    data: {
      deviceId,
      schemaVersion: RECIPE_SCHEMA_VERSION,
      sentAt: Date.now(),
      changes: [
        { kind: "opinion", recipeId, fields: { rating: 4, favorite: true }, changedAt: Date.now() },
        {
          kind: "note",
          id: crypto.randomUUID(),
          recipeId,
          text: "Add a little more zest.",
          writtenAt: "2026-10-20T12:00:00.000Z",
          changedAt: Date.now(),
        },
      ],
    },
  });
  expect(res.ok()).toBe(true);

  await page.reload();
  await expect(page.getByRole("radio", { name: "4 stars" })).toBeChecked();
  await expect(page.getByLabel("A favorite of mine")).toBeChecked();
  const notes = page.getByRole("region", { name: "Notes" }).getByRole("listitem");
  await expect(notes).toHaveCount(2);
  await expect(notes.nth(0)).toContainText("Wrapped well, it keeps at room temperature");
  await expect(notes.nth(0)).toContainText("From The Fennl kitchen");
  await expect(notes.nth(1)).toContainText("Add a little more zest.");
  await expect(notes.nth(1)).toContainText(/June\s*Oct 20, 2026/);
  await noAccessibilityProblems(page);

  // Editing: Escape leaves it as it was; Done changes it.
  await notes
    .nth(1)
    .getByRole("button", { name: /Edit your note/ })
    .click();
  const box = page.getByLabel("Your note");
  await expectBoxText(box, "Add a little more zest.");
  await box.fill("Something else");
  await page.keyboard.press("Escape");
  await expect(notes.nth(1)).toContainText("Add a little more zest.");
  await notes
    .nth(1)
    .getByRole("button", { name: /Edit your note/ })
    .click();
  await box.fill("Add a lot more zest.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(notes.nth(1)).toContainText("Add a lot more zest.");
  await expect(notes.nth(1)).toContainText(/Oct 20, 2026 · edited/);

  // Adding one: written in a card signed with your name and today's date; Ctrl+Enter adds it,
  // under the others (on a computer: an Android phone's keyboard sends Enter alone).
  const phone = info.project.name === "phone";
  if (phone) {
    // A keypad that covers the screen without shrinking the window, as an iPhone's does.
    await page.evaluate(() => {
      const fake = new EventTarget() as EventTarget & { height: number; offsetTop: number };
      fake.height = window.innerHeight;
      fake.offsetTop = 0;
      Object.defineProperty(window, "visualViewport", { value: fake, configurable: true });
    });
  }
  await page.getByRole("button", { name: "Add a note" }).click();
  await expect(box).toBeFocused();
  await expect(box).toHaveAttribute("aria-placeholder", "Write a note…");
  const card = page.locator("form").filter({ has: box });
  if (phone) {
    // The whole card shows above the tab bar, then above the keypad as it opens (owner's report
    // 2026-12-12: it "extends below the visible area").
    const bottomOf = async () => {
      const b = (await card.boundingBox())!;
      return b.y + b.height;
    };
    const tabs = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
    await expect.poll(bottomOf).toBeLessThanOrEqual(tabs.y);
    const above = await page.evaluate(() => {
      const screen = window.visualViewport as unknown as EventTarget & { height: number };
      screen.height = window.innerHeight - 300;
      screen.dispatchEvent(new Event("resize"));
      return screen.height;
    });
    await expect.poll(bottomOf).toBeLessThanOrEqual(above);
    await page.evaluate(() => delete (window as { visualViewport?: unknown }).visualViewport);
  }
  await expect(card).toContainText("June");
  await expect(card.getByRole("button", { name: "Add note" })).toBeDisabled();
  await box.fill("Doubled it for a party.");
  await noAccessibilityProblems(page);
  if (phone) await card.getByRole("button", { name: "Add note" }).click();
  else await page.keyboard.press("Control+Enter");
  await expect(notes).toHaveCount(3);
  await expect(notes.nth(2)).toContainText("Doubled it for a party.");
  await expect(page.getByRole("button", { name: "Add a note" })).toBeVisible();

  // Leaving with words not saved asks first (owner's choice 2026-10-27).
  await page.getByRole("button", { name: "Add a note" }).click();
  await box.fill("Lovely warm.");
  await page.getByRole("link", { name: "← All recipes" }).click();
  const leaving = page.getByRole("dialog", { name: "Save the note before leaving?" });
  await expect(leaving).toBeVisible();
  await leaving.getByRole("button", { name: "Keep writing" }).click();
  await expectBoxText(box, "Lovely warm.");
  // Not when the words are back as they were.
  await box.fill(" ");
  await page.getByRole("link", { name: "← All recipes" }).click();
  await expect(leaving).toBeHidden();
  await expect(recipeCard(page, "Lemon Olive Oil Cake")).toBeVisible();
  await page.getByRole("link", { name: /Lemon Olive Oil Cake/ }).click();
  await page.getByRole("button", { name: "Add a note" }).click();
  await box.fill("Lovely warm.");
  await page.getByRole("link", { name: "← All recipes" }).click();
  await leaving.getByRole("button", { name: "Save note" }).click();
  await expect(recipeCard(page, "Lemon Olive Oil Cake")).toBeVisible();
  await page.getByRole("link", { name: /Lemon Olive Oil Cake/ }).click();
  await expect(notes.nth(3)).toContainText("Lovely warm.");

  // Deleting one, with Undo.
  await notes
    .nth(3)
    .getByRole("button", { name: /Edit your note/ })
    .click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(notes).toHaveCount(3);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(notes).toHaveCount(4);

  // Anyone can change the recipe's own note.
  await notes.nth(0).getByRole("button", { name: "Edit the recipe’s note" }).click();
  await expectBoxText(page.getByLabel("The recipe's note"), /^Wrapped well/);
  await page.getByLabel("The recipe's note").fill("Keeps 3 days, wrapped.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(notes.nth(0)).toContainText("Keeps 3 days, wrapped.");

  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await page.reload();
  await expect(notes).toHaveCount(4);
  await expect(notes.nth(0)).toContainText("Keeps 3 days, wrapped.");
  await expect(notes.nth(3)).toContainText("Lovely warm.");
});

test(
  "Recipes open and close from the keyboard",
  { tag: "@desktopOnly" },
  async ({ page, context, baseURL }) => {
    await useOwnAccount(context, baseURL!);
    await page.goto("/");
    await addSamples(page);

    await page.getByRole("link", { name: /Buttermilk Pancakes/ }).focus();
    await page.keyboard.press("Enter");
    const title = page.getByRole("heading", { level: 1, name: "Buttermilk Pancakes" });
    await expect(title).toBeFocused();

    await page.getByRole("button", { name: "Not made yet" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "I made it today" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Last made today" })).toBeFocused();

    await page.getByRole("link", { name: "← All recipes" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "All recipes" })).toBeFocused();
  },
);

test("A recipe that isn't here says so", { tag: "@desktopOnly" }, async ({ page }) => {
  await page.goto(`/recipes/${crypto.randomUUID()}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "This recipe isn’t here" }),
  ).toBeVisible();
});
