import AxeBuilder from "@axe-core/playwright";
import { devices, expect, test, type Page } from "@playwright/test";
import { keys } from "./keys";
import {
  addRecipe,
  DRAFT_SAVED,
  directionsText,
  editorStatus,
  expectBoxText,
  premium,
  recipeCard,
  signInElsewhere,
  syncStatus,
} from "./recipes";
import { useOwnAccount } from "./support";

// Phase C6: the recipe editor, and your own rating, favorite and note.

async function noAccessibilityProblems(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const ingredientsBox = (page: Page) => page.getByRole("textbox", { name: "Ingredients" });
const methodBox = (page: Page) => page.getByRole("textbox", { name: "Directions" });

test("A whole recipe written with the keyboard alone", async ({ page, context, baseURL }, info) => {
  // On a laptop (U27) the editor is paired rows: time and servings come before the lines, then
  // categories, notes, where it's from and nutrition; Move to Trash is in the bar.
  const laptop = info.project.name === "desktop";
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  const key = page.keyboard;
  // Line by line, with the pause a person leaves after Enter (an Android keyboard's Enter waits).
  const typeLines = async (text: string) => {
    for (const [i, line] of text.split("\n").entries()) {
      if (i > 0) {
        await key.press("Enter");
        await page.waitForTimeout(150);
      }
      await key.type(line);
    }
  };

  await page.getByRole("button", { name: "Add recipe" }).focus();
  await key.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "New recipe" })).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  // Nothing typed yet: nothing kept (U27 part 3).
  await expect(editorStatus(page)).toHaveText("No changes yet");
  await key.type("Green Chile Stew");
  await expect(editorStatus(page)).toHaveText("Draft saved");

  await key.press("Tab");
  await expect(page.getByLabel("About this recipe")).toBeFocused();
  await key.type("June's, from the church cookbook.");

  const timesAndServings = async () => {
    await expect(page.getByLabel("Prep time")).toBeFocused();
    await key.type("20");
    await key.press("Tab");
    await key.type("2 hours");
    await key.press("Tab");
    await key.type("2 hr 20 min");
    await key.press("Tab");
    await expect(page.getByLabel("Prep time")).toHaveValue("20 min");
    await expect(page.getByLabel("Cook time")).toHaveValue("2 hr");
    // One box for how many it serves or makes (U27).
    await expect(page.getByLabel("Serves or makes")).toBeFocused();
    await key.type("6");
    await key.press("Tab");
    await expect(page.getByLabel("Difficulty")).toBeFocused();
    await key.press("e"); // Easy
  };
  const whereFrom = async () => {
    // What kind it is first (U51, owner's choices 2026-12-07), then that kind's boxes.
    await expect(page.getByRole("radio", { name: "A website" })).toBeFocused();
    await key.press("Tab");
    await key.press("Tab");
    await expect(page.getByRole("radio", { name: "A person" })).toBeFocused();
    await key.press("Space");
    await expect(page.getByRole("radio", { name: "A person" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await key.press("Tab");
    await expect(page.getByLabel("Their name")).toBeFocused();
    await key.type("June Holloway");
    // Its hint fits on one line beside nothing else (2026-12-08).
    const lines = await page.locator("#edit-source-name-hint").evaluate((hint) => {
      const style = getComputedStyle(hint);
      return Math.round(hint.getBoundingClientRect().height / parseFloat(style.lineHeight));
    });
    expect(lines).toBe(1);
  };
  const notes = async () => {
    await expect(page.getByLabel("Notes")).toBeFocused();
    await key.type("Better the next day.");
  };

  if (laptop) {
    await key.press("Tab");
    await timesAndServings();
    // Past the photos (what they offer depends on the plan), to Ingredients.
    for (let i = 0; i < 6; i++) {
      await key.press("Tab");
      if (await ingredientsBox(page).evaluate((el) => el === document.activeElement)) break;
    }
  } else {
    await key.press("Tab");
  }

  // Ingredients: one per line. A heading is recognised; a line moves with Alt+↑ and goes
  // with an ordinary delete.
  await expect(ingredientsBox(page)).toBeFocused();
  await typeLines("For the stew:\n2 lb pork shoulder\n1 onion\n4 cloves garlic\n1 cup beer");
  await key.press("Alt+ArrowUp");
  await key.press("Alt+ArrowUp");
  await expectBoxText(
    ingredientsBox(page),
    "For the stew:\n2 lb pork shoulder\n1 cup beer\n1 onion\n4 cloves garlic",
  );
  // The cursor stayed on the moved line: take it out again (with a person's pauses: an Android
  // keyboard's Backspace waits for the selection).
  for (const k of [keys.lineEnd, keys.selectToLineStart, "Backspace", "Backspace"]) {
    await key.press(k);
    await page.waitForTimeout(150);
  }
  await expectBoxText(
    ingredientsBox(page),
    "For the stew:\n2 lb pork shoulder\n1 onion\n4 cloves garlic",
  );
  // The heading is bold in the box (U28): no read-out under it.
  await expect(ingredientsBox(page).locator(".cm-le-heading")).toHaveText(["For the stew:"]);

  // Directions: steps, then the heading button for a line Fennl didn't read as a heading.
  await key.press("Tab");
  await expect(methodBox(page)).toBeFocused();
  await typeLines(
    "1. Brown the pork.\n2. Add onion and garlic; simmer 2 hours.\nServing\nTop with cilantro.",
  );
  await key.press("ArrowUp");
  // ⌘B / Ctrl+B makes the cursor's line a heading (U49: no buttons above the box).
  await key.press("ControlOrMeta+b");
  await expect(methodBox(page)).toBeFocused();
  await expect(methodBox(page).locator(".cm-le-heading")).toHaveText(["Serving"]);
  await expect(page.getByRole("button", { name: "How Fennl reads it" })).toHaveCount(0);

  // A category, made by typing its name (phase C7); on a laptop in the flyout from "+ Add a
  // category" (U27), which Escape closes, back on its button.
  await key.press("Tab");
  if (laptop) {
    const addCategory = page.getByRole("button", { name: "Add a category" });
    await expect(addCategory).toBeFocused();
    await key.press("Enter");
    await expect(page.getByRole("combobox", { name: "Find or add a category" })).toBeFocused();
  } else {
    await expect(page.getByRole("combobox", { name: "Add a category" })).toBeFocused();
  }
  await key.type("Mexican");
  await key.press("Enter");
  await expect(page.getByRole("list", { name: "This recipe's categories" })).toContainText(
    "Mexican",
  );
  if (laptop) {
    await key.press("Escape");
    await expect(page.getByRole("button", { name: "Add a category" })).toBeFocused();
  }
  // Into the draft: no "Added to" bar of its own (the editor's Undo takes it back). Its chip comes
  // after "Add a category", so it never moves (owner's choice 2026-12-05).
  await key.press("Tab");
  await expect(page.getByRole("button", { name: "Take out of Mexican" })).toBeFocused();
  await key.press("Tab");
  if (laptop) {
    await notes();
    await key.press("Tab");
    await whereFrom();
  } else {
    await timesAndServings();
    await key.press("Tab");
    await whereFrom();
    await key.press("Tab");
    await notes();
  }
  await expect(editorStatus(page)).toHaveText("Draft saved");
  await noAccessibilityProblems(page);

  // Nutrition (phase F4) is closed until opened: one stop on the way.
  await key.press("Tab");
  await expect(page.locator("summary").filter({ hasText: "Nutrition per serving" })).toBeFocused();
  const done = page.getByRole("button", { name: "Save", exact: true });
  await expect(done).toHaveCount(1);
  // The only Done is in the bar at the top, which stays in view; back up to it (U23, owner's
  // choice 2026-11-07). A new recipe has no Move to Trash (U27 part 3: it's only a draft).
  await expect(page.getByRole("button", { name: "Move to Trash" })).toHaveCount(0);
  for (let i = 0; i < 60; i++) {
    if (await done.evaluate((el) => el === document.activeElement)) break;
    await key.press("Shift+Tab");
  }
  await expect(done).toBeFocused();
  await key.press("Enter");

  // The recipe page shows all of it.
  await expect(page.getByRole("heading", { level: 1, name: "Green Chile Stew" })).toBeVisible();
  await expect(page.getByText("June's, from the church cookbook.")).toBeVisible();
  await expect(page.getByText("June Holloway", { exact: true })).toBeVisible();
  // The recipe's own note says where it came from (U7).
  await expect(page.getByText("From June Holloway")).toBeVisible();
  const ingredients = page.getByRole("region", { name: "Ingredients" });
  await expect(ingredients.getByRole("heading", { name: "For the stew:" })).toBeVisible();
  await expect(ingredients.getByRole("listitem")).toHaveText([
    "2 lb pork shoulder",
    "1 onion",
    "4 cloves garlic",
  ]);
  const method = page.getByRole("region", { name: "Directions" });
  await expect(method.getByRole("heading", { name: "Serving" })).toBeVisible();
  // Numbering carries on after the heading.
  await expect(method.locator("ol").last().locator("li").first()).toHaveAttribute("id", "step-3");
  await expect(page.getByText("2 hr 20 min")).toBeVisible();
  // "Serves 6", said once, with the ingredients (owner's choice 2026-10-25).
  await expect(page.getByRole("region", { name: "Ingredients" })).toContainText("Serves 6");
  await expect(page.getByText("Easy")).toBeVisible();
  await expect(page.getByText("Better the next day.")).toBeVisible();
});

test(
  "Undo and redo go back and forward through the draft",
  { tag: "@desktopOnly" },
  async ({ page, context, baseURL }) => {
    await useOwnAccount(context, baseURL!);
    await page.goto("/");
    await addRecipe(page, "Pozole");
    await page.getByRole("link", { name: /Pozole/ }).click();
    await page.getByRole("link", { name: "Edit recipe" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Edit recipe" })).toBeVisible();
    // No Undo and Redo in the laptop's bar (owner's choice 2026-12-07): ⌘Z and ⌘⇧Z, anywhere in
    // the editor but the boxes that keep the browser's own.
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Redo" })).toHaveCount(0);
    await expect(editorStatus(page)).toHaveText("No changes yet");

    const title = page.getByLabel("Title", { exact: true });
    await title.fill("Pozole rojo");
    await expect(editorStatus(page)).toHaveText("Draft saved · 1 change");
    await page.getByLabel("Notes").fill("Hominy from the can is fine.");
    await expect(editorStatus(page)).toHaveText("Draft saved · 2 changes");

    // In the Notes box, then out of the boxes.
    await page.keyboard.press("ControlOrMeta+z");
    await expectBoxText(page.getByLabel("Notes"), "");
    await expect(title).toHaveValue("Pozole rojo");
    await page.getByRole("heading", { level: 1, name: "Edit recipe" }).click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(title).toHaveValue("Pozole");
    await expect(editorStatus(page)).toHaveText("No changes yet");
    await page.keyboard.press("ControlOrMeta+Shift+Z");
    await expect(title).toHaveValue("Pozole rojo");
    await expect(editorStatus(page)).toHaveText("Draft saved · 1 change");

    // What undo left is the draft, kept when the page reloads; the recipe box hasn't changed.
    await page.reload();
    await expect(title).toHaveValue("Pozole rojo");
    await expectBoxText(page.getByLabel("Notes"), "");
    await expect(editorStatus(page)).toHaveText("Draft saved · 1 change");
    await page.goto("/");
    await expect(recipeCard(page, "Pozole rojo")).toHaveCount(0);
    await expect(recipeCard(page, "Pozole")).toBeVisible();
  },
);

test(
  "A problem holds back only its own field",
  { tag: "@desktopOnly" },
  async ({ page, context, baseURL }) => {
    await useOwnAccount(context, baseURL!);
    await page.goto("/");
    await addRecipe(page, "Birria");
    await page.getByRole("link", { name: /Birria/ }).click();
    await page.getByRole("link", { name: "Edit recipe" }).click();

    await page.getByRole("radio", { name: "A website" }).click();
    const address = page.getByLabel("Web address");
    await address.fill("http://");
    await page.getByLabel("Notes").fill("Use guajillo and ancho.");
    await expect(address).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("This doesn't look like a web address.")).toBeVisible();
    // Kept in the draft as typed (U27 part 3); Done holds the check.
    await expect(editorStatus(page)).toHaveText("Draft saved · 2 changes");

    // Done points at the problem instead of leaving.
    await page.getByRole("button", { name: "Save", exact: true }).first().click();
    await expect(address).toBeFocused();

    await address.fill("example.com/birria");
    await address.blur();
    await expect(address).toHaveValue("https://example.com/birria");
    await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
    await page.getByRole("button", { name: "Save", exact: true }).first().click();
    await expect(page.getByRole("link", { name: "example.com" })).toBeVisible();
    await expect(page.getByText("Use guajillo and ancho.")).toBeVisible();
  },
);

test(
  "Premium: a typo fixed on the phone shows on the laptop",
  { tag: "@desktopOnly" },
  async ({ page, context, browser, baseURL }) => {
    const email = await useOwnAccount(context, baseURL!);
    await premium(context, baseURL!);
    await page.goto("/");
    await addRecipe(page, "Tamales de rajsa");
    await expect(syncStatus(page)).toHaveText("Saved to cloud");

    const phone = await signInElsewhere(browser, baseURL!, email, devices["iPhone 13"]);
    await phone.getByRole("link", { name: /Tamales de rajsa/ }).click();
    await phone.getByRole("link", { name: "Edit recipe" }).click();
    await phone.getByLabel("Title", { exact: true }).fill("Tamales de rajas");
    await expect(editorStatus(phone)).toHaveText("Draft saved · 1 change");
    await noAccessibilityProblems(phone);
    await phone.getByRole("button", { name: "Save", exact: true }).first().click();
    await expect(phone.getByRole("heading", { level: 1, name: "Tamales de rajas" })).toBeVisible();
    await expect(syncStatus(phone)).toHaveText("Saved to cloud");
    await phone.context().close();

    await page.reload();
    await expect(recipeCard(page, "Tamales de rajas")).toBeVisible();
  },
);

test(
  "Your rating, favorite and note are kept, and only you set them",
  { tag: "@desktopOnly" },
  async ({ page, context, baseURL }) => {
    await useOwnAccount(context, baseURL!);
    await page.goto("/");
    await addRecipe(page, "Capirotada");
    await page.getByRole("link", { name: /Capirotada/ }).click();

    // Your stars and heart are on the line under the title (owner's choice 2026-10-25).
    const yours = page.getByRole("group", { name: "Your rating" });
    await expect(yours.getByRole("radio", { name: "No rating" })).toBeChecked();
    // Pointing at the fourth star lights the first four, not only the fourth (2026-12-12).
    const stars = yours.locator("label[title$='star'], label[title$='stars']");
    await stars.nth(3).hover();
    const lit = await stars.evaluateAll((els) =>
      els.map((el) => getComputedStyle(el).webkitTextStrokeWidth === "0px"),
    );
    expect(lit).toEqual([true, true, true, true, false]);
    await yours.getByRole("radio", { name: "4 stars" }).focus();
    await page.keyboard.press("Space");
    await expect(yours.getByRole("radio", { name: "4 stars" })).toBeChecked();
    await page.keyboard.press("ArrowRight");
    await expect(yours.getByRole("radio", { name: "5 stars" })).toBeChecked();
    await page.getByLabel("A favorite of mine").check({ force: true });
    // With no note yet, just a way to add one.
    await page.getByRole("button", { name: "Add a note" }).click();
    await expect(page.getByLabel("Your note")).toBeFocused();
    await page.getByLabel("Your note").fill("Mom's, with extra raisins.");
    await page.getByRole("button", { name: "Add note" }).click();
    await expect(page.getByText("Mom's, with extra raisins.", { exact: true })).toBeVisible();
    await expect(syncStatus(page)).toHaveText("Saved to cloud");
    await noAccessibilityProblems(page);

    await page.reload();
    await expect(yours.getByRole("radio", { name: "5 stars" })).toBeChecked();
    await expect(page.getByLabel("A favorite of mine")).toBeChecked();
    await expect(page.getByText("Mom's, with extra raisins.", { exact: true })).toBeVisible();
    // And taken back.
    await yours.getByRole("radio", { name: "No rating" }).focus();
    await page.keyboard.press("Space");
    await expect(yours.getByRole("radio", { name: "No rating" })).toBeChecked();
  },
);

test(
  "Free: editing pauses offline, and the draft is kept when the connection is back",
  { tag: "@desktopOnly" },
  async ({ page, context, baseURL }) => {
    await useOwnAccount(context, baseURL!);
    await page.goto("/");
    await addRecipe(page, "Arroz rojo");
    await page.getByRole("link", { name: /Arroz rojo/ }).click();
    await page.getByRole("link", { name: "Edit recipe" }).click();
    await expect(syncStatus(page)).toHaveText("Saved to cloud");

    await page.getByLabel("Notes").fill("Toast the rice first.");
    await context.setOffline(true);
    await expect(
      page.getByText("Editing is paused until this device is back online."),
    ).toBeVisible();
    await expect(page.getByLabel("Notes")).toHaveAttribute("aria-readonly", "true");
    // In red, and Done waits for the connection (U27 part 3).
    await expect(editorStatus(page)).toHaveText("Can’t save the draft: no connection");
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();

    await context.setOffline(false);
    await expect(page.getByLabel("Notes")).not.toHaveAttribute("aria-readonly", "true", {
      timeout: 15_000,
    });
    await expect(editorStatus(page)).toHaveText("Draft saved · 1 change", { timeout: 15_000 });
    await page.reload();
    await expectBoxText(page.getByLabel("Notes"), "Toast the rice first.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Toast the rice first.")).toBeVisible();
  },
);

test(
  "Premium: the draft waits on the device with no connection, then goes to the account",
  { tag: "@desktopOnly" },
  async ({ page, context, baseURL }) => {
    await useOwnAccount(context, baseURL!);
    await premium(context, baseURL!);
    await page.goto("/");
    await expect(syncStatus(page)).toHaveText("Saved to cloud");
    await addRecipe(page, "Sopa de lima");
    await page.getByRole("link", { name: /Sopa de lima/ }).click();
    await page.getByRole("link", { name: "Edit recipe" }).click();
    await expect(syncStatus(page)).toHaveText("Saved to cloud");

    await context.setOffline(true);
    await page.getByLabel("Notes").fill("Charred tortillas on top.");
    await expect(editorStatus(page)).toHaveText("Draft kept on this device · waiting to connect");
    await expect(page.getByLabel("Notes")).not.toHaveAttribute("aria-readonly", "true");
    await context.setOffline(false);
    await expect(editorStatus(page)).toHaveText("Draft saved · 1 change", { timeout: 15_000 });
    const drafts = (await (await page.request.get("/api/drafts")).json()) as {
      drafts: { data: { fields: { notes?: string } } }[];
    };
    expect(drafts.drafts.map((d) => d.data.fields.notes)).toEqual(["Charred tortillas on top."]);
  },
);

// At the bottom of the editor on a phone (U23); in the bar on a laptop (U27).
test("Move to Trash from the editor", async ({ page, context, baseURL }) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");

  // Not for a new recipe: until Done it's only a draft (U27 part 3).
  await page.getByRole("button", { name: "Add recipe" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New recipe" })).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill("Arroz rojo");
  await expect(editorStatus(page)).toHaveText("Draft saved");
  await expect(page.getByRole("button", { name: "Move to Trash" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  // No words under it (U27, owner's choice 2026-11-21).
  await expect(page.getByRole("button", { name: "Move to Trash" })).toBeVisible();
  await expect(page.getByText("It stays in Trash for 30 days")).toHaveCount(0);

  // The saved recipe goes to Trash, its draft with it, and the list says so with Undo.
  await page.getByLabel("Notes").fill("Toast the rice first.");
  await expect(editorStatus(page)).toHaveText("Draft saved · 1 change");
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await expect(page.getByRole("status").filter({ hasText: "to Trash." })).toHaveText(
    "Moved “Arroz rojo” to Trash.",
  );
  await expect(recipeCard(page, "Arroz rojo")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(recipeCard(page, "Arroz rojo")).toBeVisible();
  await recipeCard(page, "Arroz rojo").getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Arroz rojo" })).toBeVisible();
  await expect(page.getByText("Toast the rice first.")).toHaveCount(0);
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await expect(editorStatus(page)).toHaveText("No changes yet");
  await expectBoxText(page.getByLabel("Notes"), "");
});

// U27 (owner's choices 2026-11-21, the mockup "C3"): on a laptop the editor's bar has Move to
// Trash, Discard changes and Save as the one ink button (Undo and Redo left it 2026-12-07). U28 part 2: Directions is one box, its step
// numbers in the margin; "How Fennl reads it" is gone (owner's choice 2026-11-29).
test("On a laptop, the bar, and Directions as one box numbered in its margin", async ({
  page,
  context,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "desktop", "The laptop layout");
  await useOwnAccount(context, baseURL!);
  await page.goto("/");

  await page.getByRole("button", { name: "Add recipe" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New recipe" })).toBeVisible();
  const bar = page.locator("article > div").first();
  // A new recipe: no Move to Trash. Discard changes is greyed with nothing typed (U27 part 3).
  await expect(bar.getByRole("button")).toHaveText(["Discard changes", "Save"]);
  await expect(bar.getByRole("button", { name: "Discard changes" })).toBeDisabled();
  await expect(editorStatus(page)).toHaveText("No changes yet");
  // An empty list shows no example (owner's request 2026-12-07: "It gets old fast").
  await expect(methodBox(page).locator(".cm-placeholder")).toHaveCount(0);
  await expect(page.getByText("How Fennl reads it")).toHaveCount(0);

  await page.getByLabel("Title", { exact: true }).fill("Pozole");
  await expect(editorStatus(page)).toHaveText("Draft saved");
  await expect(bar.getByRole("button", { name: "Discard changes" })).toBeEnabled();

  // One box: the steps numbered in the margin, skipping a heading and a blank line.
  await methodBox(page).click();
  await page.keyboard.type("Soak the hominy.\nFOR THE BROTH\nSimmer the pork.\n\nAdd the chiles.");
  const numbers = page
    .locator('section[data-list="directions"]')
    .locator(".cm-gutterElement:visible .cm-le-num:not(.cm-le-faint)");
  await expect(numbers).toHaveText(["1", "2", "3"]);
  await expect(methodBox(page).locator(".cm-le-heading")).toHaveText(["FOR THE BROTH"]);
  // Heading (⌘B) acts on the step the cursor is on; the numbers follow.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(numbers).toHaveText(["1", "2"]);
  await expect(methodBox(page)).toBeFocused();
  expect(await directionsText(page)).toBe(
    "Soak the hominy.\nFOR THE BROTH\nSimmer the pork.\n\nAdd the chiles.",
  );
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  await noAccessibilityProblems(page);
});

// U27 part 3 (owner's choices 2026-11-21 and 22, the mockup "C3"): every change is kept as a
// draft; the recipe box changes only at Done, and Discard changes throws the draft away after
// asking.
test("Drafts: Done applies them, Discard changes asks first and throws them away", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  await addRecipe(page, "Caldo de res");
  await page.getByRole("link", { name: /Caldo de res/ }).click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  const discardChanges = page.getByRole("button", { name: "Discard changes" });
  await expect(editorStatus(page)).toHaveText("No changes yet");
  await expect(discardChanges).toBeDisabled();

  await page.getByLabel("Notes").fill("Corn on the cob in each bowl.");
  await expect(editorStatus(page)).toHaveText("Draft saved · 1 change");
  await expect(discardChanges).toBeEnabled();

  // Left without Done: the recipe page shows the saved recipe; the editor brings the draft back.
  await page.goto("/");
  await page.getByRole("link", { name: /Caldo de res/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Caldo de res" })).toBeVisible();
  await expect(page.getByText("Corn on the cob in each bowl.")).toHaveCount(0);
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await expectBoxText(page.getByLabel("Notes"), "Corn on the cob in each bowl.");

  // The question, under the button; Escape and Cancel close it, back on the button.
  await discardChanges.click();
  const question = page.getByRole("alertdialog", { name: "Discard your changes?" });
  await expect(question).toContainText("The recipe goes back to how it was saved.");
  await expect(question.getByRole("button", { name: "Discard" })).toBeFocused();
  await noAccessibilityProblems(page);
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(discardChanges).toBeFocused();
  await discardChanges.click();
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toHaveCount(0);
  await expect(discardChanges).toBeFocused();
  await expectBoxText(page.getByLabel("Notes"), "Corn on the cob in each bowl.");

  // Discard: the editor closes, back where it was opened from (the recipe's page, owner's request
  // 2026-12-07), the recipe as it was saved; Back doesn't return to the editor's changes.
  await discardChanges.click();
  await question.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Caldo de res" })).toBeVisible();
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/);
  await expect(page.getByText("You have changes that aren't saved yet.")).toHaveCount(0);
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await expectBoxText(page.getByLabel("Notes"), "");
  await expect(editorStatus(page)).toHaveText("No changes yet");
  await expect(discardChanges).toBeDisabled();

  // Done applies what's changed.
  await page.getByLabel("Notes").fill("Lime on the side.");
  await expect(editorStatus(page)).toHaveText("Draft saved · 1 change");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Lime on the side.")).toBeVisible();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  await expect
    .poll(async () => ((await (await page.request.get("/api/drafts")).json()) as { ids: [] }).ids)
    .toEqual([]);
});

test("Drafts: a new recipe with nothing in it isn't kept; discarded, it leaves no category", async ({
  page,
  context,
  baseURL,
}, info) => {
  const laptop = info.project.name === "desktop";
  await useOwnAccount(context, baseURL!);
  await page.goto("/");
  const drafts = async () =>
    ((await (await page.request.get("/api/drafts")).json()) as { ids: unknown[] }).ids;

  // Opened and left with nothing typed: no draft.
  await page.getByRole("button", { name: "Add recipe" }).click();
  await expect(editorStatus(page)).toHaveText("No changes yet");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "All recipes" })).toBeVisible();
  expect(await drafts()).toEqual([]);

  // A category before a title (the draft holds it); made only at Done.
  await page.getByRole("button", { name: "Add recipe" }).click();
  if (laptop) {
    await page.getByRole("button", { name: "Add a category" }).click();
    await page.getByRole("combobox", { name: "Find or add a category" }).fill("Brand New Shelf");
  } else {
    await page.getByRole("combobox", { name: "Add a category" }).fill("Brand New Shelf");
  }
  await page.keyboard.press("Enter");
  if (laptop) await page.keyboard.press("Escape");
  await expect(page.getByRole("list", { name: "This recipe's categories" })).toContainText(
    "Brand New Shelf",
  );
  await expect(editorStatus(page)).toHaveText("Draft saved");
  await expect.poll(drafts).toHaveLength(1);

  // Done needs a title.
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Title", { exact: true })).toHaveAttribute("aria-invalid", "true");

  const discardChanges = page.getByRole("button", { name: "Discard changes" });
  await discardChanges.click();
  const question = page.getByRole("alertdialog", { name: "Discard this new recipe?" });
  await expect(question).toContainText("It won’t be added to your recipes.");
  await question.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "All recipes" })).toBeVisible();
  await expect.poll(drafts).toEqual([]);
  await page.goto("/categories");
  await expect(page.getByRole("heading", { level: 1, name: "Categories" })).toBeVisible();
  await expect(page.getByText("Brand New Shelf")).toHaveCount(0);
});
