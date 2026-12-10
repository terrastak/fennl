import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { RECIPE_SCHEMA_VERSION, emptyRecipeContent, type RecipeContent } from "../shared/recipe";
import { directionsFromText, ingredientsFromText } from "../shared/recipeLines";
import { DRAFT_SAVED, editorStatus, linkKey, selectWords } from "./recipes";
import { useOwnAccount } from "./support";

// U28: the recipe editor's Ingredients, Directions and Notes boxes on CodeMirror (moved in from
// the phone test page in part 2, owner's choices 2026-11-29). Runs as a computer and as a phone
// (an Android phone's keyboard sends Enter and Backspace differently, and a finger taps). Nothing
// in the boxes, or below them, moves while editing except what typing itself does.

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

// --- The recipe to edit and the recipes its lines link to ---------------------------------------

const POT_PIE_INGREDIENTS = [
  "For the filling:",
  "3 Tbsp butter, divided (2 for the pan, 1 for the crust)",
  "1 medium onion, diced",
  "2 carrots, peeled and sliced",
  "2 stalks celery, sliced",
  "⅓ cup all-purpose flour",
  "2 cups chicken stock",
  "1½ cups milk",
  "1 spoonful Dijon mustard",
  "",
  "3 cups shredded cooked chicken",
  "1 cup frozen peas",
  "1 tsp fresh thyme leaves",
  "Salt and pepper",
  "",
  "For the top:",
  "1 batch Flaky Pie Crust",
  "1 egg, beaten",
].join("\n");

const POT_PIE_DIRECTIONS = [
  "Make the filling:",
  "Melt 2 Tbsp of the butter in a large pan over medium heat. Add the onion, carrots and celery and cook until soft, about 8 minutes.",
  "Stir in the flour and mustard and cook for 1 minute. Slowly whisk in the stock and milk, then simmer for 18 minutes, stirring often, until thick.",
  "Stir in the chicken, peas and thyme. Season with salt and pepper. Let it cool for 1 to 11/2 hours, or chill it overnight.",
  "",
  "Bake:",
  "Heat the oven to 400°F. Pour the filling into a 9-inch deep pie dish.",
  "Roll out the Flaky Pie Crust and lay it over the top. Crimp the edges and cut 4 slits.",
  "Brush with the egg and the rest of the butter, and bake for 25 to 30 minutes, until golden.",
].join("\n");

const POT_PIE_NOTES = [
  "Freezes well for up to 3 months. Thaw it overnight in the fridge, then bake as above.",
  "",
  "Mum always made this the day after a roast, with the leftover chicken and gravy.",
].join("\n");

interface Seeded {
  potPie: string;
  crust: string;
  otherCrust: string;
  gravy: string;
  stock: string;
  herbButter: string;
}

const minutes = (total: number) => ({
  prep: { minutes: null, text: null },
  cook: { minutes: null, text: null },
  total: { minutes: total, text: null },
});

/** Changes as another of this person's devices would send them. */
async function push(page: Page, request: APIRequestContext, baseURL: string, changes: unknown[]) {
  const deviceId = await page.evaluate(() => localStorage.getItem("fennl:device-id"));
  for (let i = 0; i < changes.length; i += 100) {
    const res = await request.post("/api/sync/push", {
      headers: { origin: baseURL },
      data: {
        deviceId,
        schemaVersion: RECIPE_SCHEMA_VERSION,
        sentAt: Date.now(),
        changes: changes.slice(i, i + 100),
      },
    });
    expect(res.ok(), await res.text()).toBe(true);
  }
}

const recipe = (id: string, fields: Partial<RecipeContent>) => ({
  kind: "recipe",
  id,
  create: { createdAt: new Date().toISOString(), import: null },
  fields: { ...emptyRecipeContent(), ...fields },
  changedAt: Date.now(),
});

const opinion = (recipeId: string, rating: number, favorite = false) => ({
  kind: "opinion",
  recipeId,
  fields: { rating, favorite },
  changedAt: Date.now(),
});

/**
 * A new account with the Chicken Pot Pie (its pie crust ingredient and step linked to the first
 * Flaky Pie Crust), two Flaky Pie Crusts to tell apart, and a few more recipes, one of which (the
 * Gravy) already uses the pot pie, so it's never offered. `more`: that many more recipes.
 */
async function seed(
  page: Page,
  context: BrowserContext,
  baseURL: string,
  options: { more?: number; notes?: string } = {},
): Promise<Seeded> {
  await useOwnAccount(context, baseURL);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "All recipes" })).toBeVisible();
  const ids: Seeded = {
    potPie: crypto.randomUUID(),
    crust: crypto.randomUUID(),
    otherCrust: crypto.randomUUID(),
    gravy: crypto.randomUUID(),
    stock: crypto.randomUUID(),
    herbButter: crypto.randomUUID(),
  };
  const gaps = { gaps: true };
  const ingredients = ingredientsFromText(POT_PIE_INGREDIENTS, [], undefined, gaps).map((l) =>
    l.text.includes("Flaky Pie Crust") ? { ...l, linkedRecipeId: ids.crust } : l,
  );
  const directions = directionsFromText(POT_PIE_DIRECTIONS, [], undefined, gaps).map((l) =>
    l.text.includes("Flaky Pie Crust") ? { ...l, linkedRecipeId: ids.crust } : l,
  );
  const changes: unknown[] = [
    recipe(ids.crust, { title: "Flaky Pie Crust", times: minutes(75) }),
    opinion(ids.crust, 5, true),
    recipe(ids.otherCrust, { title: "Flaky Pie Crust", times: minutes(40) }),
    opinion(ids.otherCrust, 4),
    recipe(crypto.randomUUID(), { title: "Pie Crust (all-butter)", times: minutes(90) }),
    recipe(ids.herbButter, { title: "Herb Butter", times: minutes(10) }),
    recipe(ids.stock, { title: "Chicken Stock", times: minutes(240) }),
    recipe(crypto.randomUUID(), { title: "Roast Chicken", times: minutes(95) }),
    recipe(ids.potPie, {
      title: "Chicken Pot Pie",
      ingredients,
      directions,
      notes: options.notes ?? POT_PIE_NOTES,
    }),
    recipe(ids.gravy, {
      title: "Gravy",
      times: minutes(20),
      ingredients: ingredientsFromText("Drippings from the Chicken Pot Pie").map((l) => ({
        ...l,
        linkedRecipeId: ids.potPie,
      })),
    }),
    ...Array.from({ length: options.more ?? 0 }, (_, i) =>
      recipe(crypto.randomUUID(), { title: `Weeknight dinner ${String(i + 1).padStart(2, "0")}` }),
    ),
  ];
  await push(page, context.request, baseURL, changes);
  await page.reload();
  return ids;
}

/** Opens a recipe's editor and waits for its boxes, and for everything around them to load. */
async function openEditor(page: Page, id: string) {
  await page.goto(`/recipes/${id}/edit`);
  await expect(page.locator(".cm-editor")).toHaveCount(3);
  await expect(box(page, "Ingredients")).toContainText("Flaky Pie Crust");
  await expect(async () => {
    const was = await layout(page);
    await page.waitForTimeout(300);
    expectSameLayout(await layout(page), was, "loading");
  }).toPass();
}

const box = (page: Page, name: "Ingredients" | "Directions" | "Notes") =>
  page.getByRole("textbox", { name, exact: true });

/** The box's margin (step numbers and link marks), beside its words. */
const marginOf = (editor: Locator) => editor.locator("xpath=..").locator(".cm-gutters");

/** The box's lines as shown (without the "?" marks). */
const shownLines = (editor: Locator) =>
  editor.evaluate((el) =>
    [...el.querySelectorAll(".cm-line")].map((line) => {
      const copy = line.cloneNode(true) as HTMLElement;
      copy.querySelectorAll(".cm-le-q").forEach((q) => q.remove());
      return copy.textContent ?? "";
    }),
  );

/** The box's words as shown, every blank line included. */
const boxText = async (editor: Locator) => (await shownLines(editor)).join("\n");

/**
 * Where every line of the three boxes is, how tall each box is, and where the form ends:
 * measured from the top of the form, so scrolling (and the bar above it) doesn't count as moving.
 */
const layout = (page: Page) =>
  page.evaluate(() => {
    const form = document.querySelector("article form")!.getBoundingClientRect();
    return {
      boxes: [...document.querySelectorAll(".cm-editor")].map((editor) => ({
        height: editor.getBoundingClientRect().height,
        tops: [...editor.querySelectorAll(".cm-line")].map(
          (l) => l.getBoundingClientRect().top - form.top,
        ),
      })),
      after: form.bottom - form.top,
    };
  });

type Layout = Awaited<ReturnType<typeof layout>>;

/** The same layout, to half a pixel (rounding). */
function expectSameLayout(after: Layout, before: Layout, when = "") {
  expect(Math.abs(after.after - before.after), `${when} the form's end`).toBeLessThanOrEqual(0.5);
  expect(after.boxes.length).toBe(before.boxes.length);
  after.boxes.forEach((editor, i) => {
    const was = before.boxes[i]!;
    expect(Math.abs(editor.height - was.height), `${when} box height`).toBeLessThanOrEqual(0.5);
    expect(editor.tops.length, `${when} lines shown`).toBe(was.tops.length);
    editor.tops.forEach((top, n) => {
      expect(
        Math.abs(top - was.tops[n]!),
        `${when} line ${n + 1} of box ${i + 1}`,
      ).toBeLessThanOrEqual(0.5);
    });
  });
}

/** Each line's height, words and whether it's a heading. */
const lineHeights = (editor: Locator) =>
  editor.locator(".cm-line").evaluateAll((lines) =>
    lines.map((l) => ({
      text: l.textContent ?? "",
      heading: l.classList.contains("cm-le-heading"),
      height: l.getBoundingClientRect().height,
    })),
  );

/** One line's height: a short line with words. */
const oneLine = async (page: Page) =>
  (await box(page, "Ingredients").locator(".cm-line", { hasText: "1 medium onion" }).boundingBox())!
    .height;

/** Every blank line and every heading in the box is exactly one line tall. */
async function expectEvenLines(editor: Locator, one: number, when = "") {
  const lines = await lineHeights(editor);
  const blank = lines.filter((l) => l.text === "");
  expect(blank.length, `${when} blank lines`).toBeGreaterThan(0);
  for (const l of lines.filter((l) => l.text === "" || l.heading)) {
    expect(Math.abs(l.height - one), `${when} ${JSON.stringify(l)}`).toBeLessThanOrEqual(0.5);
  }
}

/**
 * In the middle of the screen, clear of the bars stuck at its top. A phone takes a tap straight
 * after scrolling as the end of the scroll, as a person's finger would never tap so soon.
 */
async function centre(target: Locator) {
  const scrolled = await target.evaluate((el) => {
    const was = window.scrollY;
    el.scrollIntoView({ block: "center", inline: "nearest" });
    return window.scrollY !== was;
  });
  if (scrolled) await target.page().waitForTimeout(400);
}

/** A click on a computer, a tap on a phone, a little way into the line. */
async function pressOn(page: Page, target: Locator, phone: boolean) {
  await centre(target);
  const b = (await target.boundingBox())!;
  const [x, y] = [b.x + Math.min(20, b.width / 2), b.y + b.height / 2];
  if (phone) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** A click on a computer, a tap on a phone, in the middle of `target`. */
async function tapOn(page: Page, target: Locator, phone: boolean) {
  if (!(await target.evaluate((el) => el.closest("[role=dialog]")))) await centre(target);
  const b = (await target.boundingBox())!;
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  if (phone) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** Whether the cursor is on `line` (a `.cm-line`). */
const cursorOn = (line: Locator) =>
  line.evaluate((el) => {
    const node = getSelection()?.focusNode ?? null;
    const at = node instanceof Element ? node : (node?.parentElement ?? null);
    return at?.closest(".cm-line") === el;
  });

/** Keys one at a time, with the pause a person leaves (an Android keyboard's Enter waits). */
async function press(page: Page, key: string, times = 1) {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key);
    await page.waitForTimeout(120);
  }
}

/** The cursor at the end of the box. */
async function toEnd(page: Page, editor: Locator) {
  await editor.click();
  await press(page, "Control+End");
}

/** Out of the boxes. */
const leave = (page: Page) => page.getByRole("heading", { level: 1 }).click();

const numbers = (editor: Locator) =>
  editor.locator("xpath=..").locator(".cm-gutterElement:visible .cm-le-num:not(.cm-le-faint)");

// No Undo and Redo buttons in the laptop's bar (owner's choice 2026-12-07): the keys, on phones too.
const undo = (page: Page) => page.keyboard.press("ControlOrMeta+z");
// A capital Z, as a browser sends it with Shift.
const redo = (page: Page) => page.keyboard.press("ControlOrMeta+Shift+Z");

/** A paste into the box with the cursor, as the browser sends it. */
async function paste(page: Page, text: string) {
  await page.evaluate((words) => {
    const data = new DataTransfer();
    data.setData("text/plain", words);
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
}

const COOL = "Let it cool";
const gapNote = (page: Page) => page.getByRole("dialog", { name: "What Fennl couldn't read" });
const linkMenu = (page: Page) => page.getByRole("dialog", { name: "Linked recipe" });
const finder = (page: Page) => page.getByRole("dialog", { name: "Link a recipe" });
/** The pie crust line's words: the whole line links to the Flaky Pie Crust (made before U49). */
const crustLink = (page: Page) => box(page, "Ingredients").locator(".cm-le-linked").first();
/** Linked words (U49) in a box. */
const wordLinks = (editor: Locator) => editor.locator(".cm-le-word-link");
/** The toolbar over selected words (U49). */
const tools = (page: Page) => page.getByRole("toolbar", { name: "Selected words" });
/** An empty line's faint Heading or Link a recipe (U49): for a mouse or a finger only. */
const emptyTool = (editor: Locator, tool: "heading" | "link") =>
  editor.locator(`.cm-le-empty-tool[data-tool="${tool}"]`);
/** The link menu's card: the linked recipe as the recipe list shows it. */
const linkedCard = (page: Page) => linkMenu(page).getByTestId("recipe-card");
/** The finder's matches, by what a screen reader hears for each. */
const matchNames = (find: Locator) =>
  find
    .getByRole("list", { name: "Recipes to link" })
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((b) => b.getAttribute("aria-label")));

/** Whether a floating menu is within the screen's width. */
async function expectOnScreen(page: Page, menu: Locator) {
  const at = (await menu.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(at.x).toBeGreaterThanOrEqual(0);
  expect(at.x + at.width).toBeLessThanOrEqual(width);
}

/** A floating menu or finder: whole on the screen, under the bars at the top, above the tab bar. */
async function expectClear(page: Page, menu: Locator) {
  const at = (await menu.boundingBox())!;
  // A phone's tab bar, across the bottom of the screen.
  const { width, height } = page.viewportSize()!;
  const tabs = page.getByRole("navigation", { name: "Main" });
  const box = (await tabs.isVisible()) ? await tabs.boundingBox() : null;
  const limit = box && box.width > width * 0.8 && box.y > height / 2 ? box.y : height;
  expect(at.y + at.height).toBeLessThanOrEqual(limit + 1);
  const bar = await page.evaluate(() => {
    const status = document.querySelector("[data-editor-status]");
    let at: Element | null = status;
    while (at && getComputedStyle(at).position !== "sticky") at = at.parentElement;
    return at ? at.getBoundingClientRect().bottom : 0;
  });
  expect(at.y).toBeGreaterThanOrEqual(bar - 1);
}

let ids: Seeded;

test.beforeEach(async ({ page, context, baseURL }) => {
  ids = await seed(page, context, baseURL!);
  await openEditor(page, ids.potPie);
});

test(
  "shows the recipe as Fennl reads it, Notes included",
  { tag: "@desktopOnly" },
  async ({ page }) => {
    const ingredients = box(page, "Ingredients");
    const directions = box(page, "Directions");
    await expect(ingredients.locator(".cm-le-heading")).toHaveText([
      "For the filling:",
      "For the top:",
    ]);
    await expect(directions.locator(".cm-le-heading")).toHaveText(["Make the filling:", "Bake:"]);
    // The one part Fennl can't read, a typo: underlined, with a "?" at the end of the line.
    await expect(directions.locator(".cm-le-unsure")).toHaveText(["1 to 11/2 hours"]);
    await expect(directions.locator(".cm-le-q")).toHaveCount(1);
    // The pie crust lines link to the Flaky Pie Crust recipe, as a whole: underlined.
    await expect(ingredients.locator(".cm-le-linked")).toHaveText(["1 batch Flaky Pie Crust"]);
    await expect(directions.locator(".cm-le-linked")).toHaveCount(1);
    // Times underlined; step numbers carry on after the blank line and the heading.
    await expect(directions.locator(".cm-le-time")).toHaveText([
      "8 minutes",
      "1 minute",
      "18 minutes",
      "25 to 30 minutes",
    ]);
    await expect(numbers(directions)).toHaveText(["1", "2", "3", "4", "5", "6"]);
    // The blank lines between groups, as saved (one each).
    expect(await boxText(ingredients)).toBe(POT_PIE_INGREDIENTS);
    expect(await boxText(directions)).toBe(POT_PIE_DIRECTIONS);
    expect(await boxText(box(page, "Notes"))).toBe(POT_PIE_NOTES);
    // No "How Fennl reads it" any more.
    await expect(page.getByText("How Fennl reads it")).toHaveCount(0);
    await expectAccessible(page);
  },
);

test("blank lines and headings are as tall as any other line, in the box or not", async ({
  page,
}) => {
  const ingredients = box(page, "Ingredients");
  const directions = box(page, "Directions");
  const one = await oneLine(page);
  await expectEvenLines(ingredients, one, "outside");
  await expectEvenLines(directions, one, "outside");
  // With the cursor on a line with words, then on a blank line.
  await ingredients.getByText("1 cup frozen peas").click();
  await expectEvenLines(ingredients, one, "on words");
  await ingredients.locator(".cm-line").nth(9).click();
  await expectEvenLines(ingredients, one, "on a blank line");
  await directions.locator(".cm-line").nth(4).click();
  await expectEvenLines(directions, one, "on a blank step");
});

test("clicking, tapping, tabbing, arrowing and leaving move nothing", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const ingredients = box(page, "Ingredients");
  const directions = box(page, "Directions");
  const notes = box(page, "Notes");
  const texts = [await boxText(ingredients), await boxText(directions), await boxText(notes)];
  const start = await layout(page);
  const same = async (when: string) => {
    await page.waitForTimeout(100);
    expectSameLayout(await layout(page), start, when);
  };

  // Tabbing in, then out again.
  await ingredients.focus();
  await same("focused");
  await leave(page);
  await expect(ingredients).not.toBeFocused();
  await same("left");

  // Words, a blank line, a heading and a line with a "?" in each box, in and out of each box.
  const targets = [
    [ingredients, ingredients.locator(".cm-line", { hasText: "1 medium onion" }), "words"],
    [ingredients, ingredients.locator(".cm-line").nth(9), "blank"],
    [ingredients, ingredients.locator(".cm-line", { hasText: "For the top:" }), "heading"],
    [ingredients, ingredients.locator(".cm-line", { hasText: "Flaky Pie Crust" }), "link"],
    [directions, directions.locator(".cm-line", { hasText: "Heat the oven" }), "words"],
    [directions, directions.locator(".cm-line").nth(4), "blank"],
    [directions, directions.locator(".cm-line", { hasText: /^Bake:$/u }), "heading"],
    [directions, directions.locator(".cm-line", { hasText: COOL }), "?"],
    [ingredients, ingredients.locator(".cm-line").nth(14), "blank"],
    [notes, notes.locator(".cm-line").first(), "words"],
    [notes, notes.locator(".cm-line").nth(1), "blank"],
  ] as const;
  for (const [editor, line, kind] of targets) {
    await line.scrollIntoViewIfNeeded();
    await pressOn(page, line, phone);
    await expect(editor).toBeFocused();
    await expect.poll(() => cursorOn(line), `cursor on ${kind}`).toBe(true);
    // Back on a line Fennl can't read without typing: its "?" stays, to tap.
    if (kind === "?") await expect(line.locator(".cm-le-q")).toBeVisible();
    await same(`on ${kind}`);
  }
  await leave(page);
  await same("left again");

  // Through every line of each box with the arrow keys (blank lines and headings included).
  for (const editor of [ingredients, directions, notes]) {
    await editor.click();
    await press(page, "Control+Home");
    const presses = (await editor.locator(".cm-line").count()) + 8;
    for (let i = 0; i < presses; i++) {
      await page.keyboard.press("ArrowDown");
      expectSameLayout(await layout(page), start, `arrow ${i + 1}`);
    }
    await press(page, "Control+Home");
    await same("back to the top");
  }
  await leave(page);
  await same("left at the end");
  // Nothing was changed.
  expect([await boxText(ingredients), await boxText(directions), await boxText(notes)]).toEqual(
    texts,
  );
  await expect(editorStatus(page)).toHaveText(/^No changes/);
});

test("a heading turns bold once its line is left, and nothing moves", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  await ingredients.getByText("2 carrots, peeled and sliced").click();
  await press(page, "End");
  await press(page, "Enter");
  await page.keyboard.type("Vegetables");
  const before = await layout(page);
  await page.keyboard.type(":");
  const heading = ingredients.locator(".cm-line", { hasText: /^Vegetables:$/u });
  // Not while it's typed (owner's request 2026-12-07: a colon doesn't make it bold, then plain).
  await page.waitForTimeout(150);
  await expect(heading).not.toHaveClass(/cm-le-heading/);
  expectSameLayout(await layout(page), before, "colon typed");
  // Off the line, up and down, and out of the box: no line above or below it moves.
  await press(page, "ArrowDown");
  await expect(heading).toHaveClass(/cm-le-heading/);
  expectSameLayout(await layout(page), before, "line below");
  await press(page, "ArrowUp", 2);
  expectSameLayout(await layout(page), before, "line above");
  await leave(page);
  await page.waitForTimeout(100);
  expectSameLayout(await layout(page), before, "box left");

  // Ctrl+B makes a line plain for good, and a heading again.
  await heading.click();
  await press(page, "Control+b");
  await expect(heading).not.toHaveClass(/cm-le-heading/);
  await press(page, "Control+b");
  await expect(heading).toHaveClass(/cm-le-heading/);
  // So does the toolbar over selected words, showing the line it changes while pointed at.
  await selectWords(ingredients, "Vegetables");
  const toolbarHeading = tools(page).getByRole("button", { name: /Heading/ });
  await expect(toolbarHeading).toHaveAttribute("aria-pressed", "true");
  await toolbarHeading.hover();
  await expect(heading).toHaveClass(/cm-le-preview/);
  await toolbarHeading.click();
  await expect(heading).not.toHaveClass(/cm-le-heading/);
  await expect(ingredients).toBeFocused();
  await press(page, "Control+b");
  await expect(heading).toHaveClass(/cm-le-heading/);
  expectSameLayout(await layout(page), before, "Heading");
  // Its words never change.
  expect((await shownLines(ingredients)).slice(3, 5)).toEqual([
    "2 carrots, peeled and sliced",
    "Vegetables:",
  ]);
});

test("several blank lines stay as typed while editing, and are one after Done", async ({
  page,
}) => {
  const ingredients = box(page, "Ingredients");
  const one = await oneLine(page);
  await ingredients.getByText("1 cup frozen peas").click();
  await press(page, "End");
  const before = await layout(page);
  await press(page, "Enter", 3);
  await expect
    .poll(async () => (await shownLines(ingredients)).slice(11, 16))
    .toEqual(["1 cup frozen peas", "", "", "", "1 tsp fresh thyme leaves"]);
  const blanks = [12, 13, 14].map((n) => ingredients.locator(".cm-line").nth(n));
  for (const line of blanks) {
    expect(Math.abs((await line.boundingBox())!.height - one)).toBeLessThanOrEqual(0.5);
  }
  await expect.poll(() => cursorOn(blanks[2]!)).toBe(true);
  // The lines above don't move.
  const typed = await layout(page);
  typed.boxes[0]!.tops.slice(0, 12).forEach((top, n) => {
    expect(Math.abs(top - before.boxes[0]!.tops[n]!), `line ${n + 1}`).toBeLessThanOrEqual(0.5);
  });
  // Leaving the line, then the box: they stay full size, and nothing moves, while the draft is
  // kept.
  await press(page, "ArrowDown");
  expectSameLayout(await layout(page), typed, "line left");
  await leave(page);
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  expectSameLayout(await layout(page), typed, "box left");
  expect(await boxText(ingredients)).toContain("1 cup frozen peas\n\n\n\n1 tsp fresh thyme");
  // Undo and Redo bring back exactly what was typed.
  await undo(page);
  await expect.poll(() => boxText(ingredients)).toBe(POT_PIE_INGREDIENTS);
  await redo(page);
  await expect.poll(() => boxText(ingredients)).toContain("peas\n\n\n\n1 tsp fresh thyme");

  // Done: one gap, on the recipe page and back in the editor.
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Chicken Pot Pie" })).toBeVisible();
  const list = page.getByRole("region", { name: "Ingredients" });
  await expect(list.locator("li[data-gap]")).toHaveText([
    "3 cups shredded cooked chicken",
    "1 tsp fresh thyme leaves",
  ]);
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await expect(page.locator(".cm-editor")).toHaveCount(3);
  await expect
    .poll(() => boxText(box(page, "Ingredients")))
    .toContain("1 cup frozen peas\n\n1 tsp fresh thyme leaves");
});

test("Backspace takes a blank line, and a whole emoji", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  await ingredients.getByText("3 cups shredded cooked chicken").click();
  await press(page, "Home");
  await press(page, "Backspace");
  expect(await boxText(ingredients)).toContain("mustard\n3 cups shredded");
  await toEnd(page, ingredients);
  await page.keyboard.type(" 👍🏽");
  await press(page, "Backspace");
  expect(await boxText(ingredients)).toMatch(/1 egg, beaten $/u);
});

test(
  "Alt+↑ and Alt+↓ move the line the cursor is on",
  { tag: "@desktopOnly" },
  async ({ page }) => {
    const ingredients = box(page, "Ingredients");
    await toEnd(page, ingredients);
    // Each move is read out, a second one the same way too.
    await page.evaluate(() => {
      const said: string[] = [];
      (window as unknown as { said: string[] }).said = said;
      const live = document
        .querySelector('div[data-list="ingredients"]')!
        .querySelector(":scope > p.visually-hidden[aria-live]")!;
      new MutationObserver(() => {
        if (live.textContent) said.push(live.textContent);
      }).observe(live, { childList: true, characterData: true, subtree: true });
    });
    await press(page, "Alt+ArrowUp");
    await press(page, "Alt+ArrowUp");
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { said: string[] }).said))
      .toEqual(["Moved up", "Moved up"]);
    await press(page, "Alt+ArrowDown");
    expect((await shownLines(ingredients)).slice(-2)).toEqual([
      "1 egg, beaten",
      "1 batch Flaky Pie Crust",
    ]);
    await press(page, "Alt+ArrowDown");
    expect((await shownLines(ingredients)).slice(-2)).toEqual([
      "1 batch Flaky Pie Crust",
      "1 egg, beaten",
    ]);
  },
);

test(
  "step numbers carry on after a blank line, and an empty step shows its next number",
  { tag: "@desktopOnly" },
  async ({ page }) => {
    const directions = box(page, "Directions");
    // The blank line between step 3 and "Bake:".
    await directions.locator(".cm-line").nth(4).click();
    await expect(directions.locator("xpath=..").locator(".cm-le-faint")).toHaveText("4");
    await page.keyboard.type("Let it rest.");
    await expect(directions.locator("xpath=..").locator(".cm-le-faint")).toHaveCount(0);
    await expect(numbers(directions)).toHaveText(["1", "2", "3", "4", "5", "6", "7"]);
  },
);

test(
  "a time is underlined once its last word is finished",
  { tag: "@desktopOnly" },
  async ({ page }) => {
    const directions = box(page, "Directions");
    await toEnd(page, directions);
    await page.keyboard.type(" Chill for 20 minu");
    await expect(directions.locator(".cm-le-time", { hasText: "20" })).toHaveCount(0);
    await page.keyboard.type("tes");
    await expect(directions.locator(".cm-le-time", { hasText: "20" })).toHaveCount(0);
    await page.keyboard.type(".");
    await expect(directions.locator(".cm-le-time", { hasText: "20" })).toHaveText("20 minutes");
  },
);

/** How a part of the words is marked. */
const marking = (part: Locator) =>
  part.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      line: s.textDecorationLine,
      style: s.textDecorationStyle,
      colour: s.textDecorationColor,
      thickness: parseFloat(s.textDecorationThickness),
      background: s.backgroundColor,
    };
  });

test(
  "times and what Fennl can't read have thin dashed underlines, in different colours",
  { tag: "@desktopOnly" },
  async ({ page }) => {
    const directions = box(page, "Directions");
    const time = await marking(directions.locator(".cm-le-time").first());
    const unsure = await marking(directions.locator(".cm-le-unsure").first());
    expect(time).toMatchObject({
      line: "underline",
      style: "dashed",
      background: "rgba(0, 0, 0, 0)",
    });
    expect(time.thickness).toBeLessThanOrEqual(1.5);
    expect(unsure).toMatchObject({ line: "underline", style: "dashed" });
    expect(unsure.thickness).toBeLessThanOrEqual(1.5);
    expect(unsure.colour).not.toBe(time.colour);
  },
);

test("the ? opens its note only when tapped, floating, and nothing moves", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const directions = box(page, "Directions");
  const q = directions.locator(".cm-le-q");
  const before = await layout(page);
  const note = gapNote(page);
  await q.scrollIntoViewIfNeeded();
  await tapOn(page, q, phone);
  await expect(note).toContainText("Fennl can't read this time.");
  const change = note.getByRole("button", { name: "Change to “1 to 1½ hours”" });
  await expect(change).toBeVisible();
  // Plain words to tap, as elsewhere in Fennl: no outline.
  expect(await change.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("0px");
  // It suggests; it never tells the person what to type.
  await expect(note).not.toContainText(/written|type/iu);
  expectSameLayout(await layout(page), before, "note open");
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(note).toHaveCount(0);
  await tapOn(page, q, phone);
  await note.getByRole("button", { name: "Close" }).click();
  await expect(note).toHaveCount(0);
  await tapOn(page, q, phone);
  await expect(note).toBeVisible();
  await leave(page);
  await expect(note).toHaveCount(0);
  expectSameLayout(await layout(page), before, "note closed");

  // The cursor on the line: no note shows, the underline and the "?" stay, and a screen reader
  // hears the note's words (from a region that takes no space).
  await directions.getByText(COOL).click();
  const spoken = page.getByTestId("directions-line-note");
  await expect(spoken).toContainText("Fennl can't read this time.");
  await expect(spoken).toContainText("Fennl suggests “1 to 1½ hours”.");
  await expect(spoken).toHaveAttribute("aria-live", "polite");
  await expect(note).toHaveCount(0);
  await expect(q).toHaveCount(1);
  expectSameLayout(await layout(page), before, "cursor on the line");
  // Typing on it: no underline, no "?", no note, nothing read out, until the line is left.
  await directions.getByText("Stir in the chicken").click();
  await press(page, "Home");
  await page.keyboard.type("Now ");
  await expect(directions.locator(".cm-le-unsure")).toHaveCount(0);
  await expect(q).toHaveCount(0);
  await expect(spoken).toBeEmpty();
  await press(page, "Control+Home");
  await expect(directions.locator(".cm-le-unsure")).toHaveCount(1);
  await expect(q).toHaveCount(1);
});

test("the ? note's suggested change is made in one tap, as one Undo step", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const directions = box(page, "Directions");
  const q = directions.locator(".cm-le-q");
  const line = directions.locator(".cm-line", { hasText: COOL });
  await q.scrollIntoViewIfNeeded();
  await tapOn(page, q, phone);
  await gapNote(page).getByRole("button", { name: "Change to “1 to 1½ hours”" }).click();
  await expect(gapNote(page)).toHaveCount(0);
  await expect(line).toContainText("Let it cool for 1 to 1½ hours, or chill it overnight.");
  await expect(q).toHaveCount(0);
  await expect(line.locator(".cm-le-time")).toHaveText("1 to 1½ hours");
  // One Undo puts it back, one Redo makes it again.
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  await undo(page);
  await expect(line).toContainText("for 1 to 11/2 hours,");
  await expect(q).toHaveCount(1);
  await redo(page);
  await expect(line).toContainText("for 1 to 1½ hours,");
  await expect(q).toHaveCount(0);
});

test("with a keyboard: Alt+/ opens the note, Tab reaches its change, Enter makes it", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "A keyboard's keys");
  const directions = box(page, "Directions");
  await directions.getByText(COOL).click();
  const before = await layout(page);
  await press(page, "Alt+/");
  await expect(gapNote(page)).toContainText("Fennl can't read this time.");
  await expect(directions).toBeFocused();
  expectSameLayout(await layout(page), before, "note open");
  await press(page, "Tab");
  const change = gapNote(page).getByRole("button", { name: "Change to “1 to 1½ hours”" });
  await expect(change).toBeFocused();
  await press(page, "Enter");
  await expect(gapNote(page)).toHaveCount(0);
  await expect(directions).toBeFocused();
  expect(await boxText(directions)).toContain("for 1 to 1½ hours,");
});

test(
  "the note opens above its ? when the screen has no room below",
  { tag: "@desktopOnly" },
  async ({ page }) => {
    const directions = box(page, "Directions");
    const q = directions.locator(".cm-le-q");
    await q.scrollIntoViewIfNeeded();
    const size = page.viewportSize()!;
    const at = (await q.boundingBox())!;
    // The "?" near the bottom of a short screen.
    await page.setViewportSize({ width: size.width, height: Math.ceil(at.y + at.height + 40) });
    await q.dispatchEvent("click");
    const note = gapNote(page);
    await expect(note).toBeVisible();
    const shown = (await note.boundingBox())!;
    expect(shown.y + shown.height).toBeLessThanOrEqual((await q.boundingBox())!.y);
  },
);

test("the cursor on a link shows its recipe's card, and nothing moves", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const ingredients = box(page, "Ingredients");
  const before = await layout(page);
  await crustLink(page).scrollIntoViewIfNeeded();
  await tapOn(page, crustLink(page), phone);
  // The recipe it links to, as the recipe list's card: its first letter, title, stars and time.
  await expect(linkMenu(page)).toContainText("Links to");
  const card = linkedCard(page);
  await expect(card).toContainText("Flaky Pie Crust");
  await expect(card).toContainText("5 stars");
  await expect(card).toContainText("1 hr 15 min");
  await expect(card).toContainText("Favorite");
  expectSameLayout(await layout(page), before, "card open");
  await expectOnScreen(page, linkMenu(page));
  // The cursor stays in the words (U49): the card is beside them, not in the way of typing.
  await expect(ingredients).toBeFocused();
  // Open, Change and Remove link are plain words to click, as elsewhere in Fennl (the owner's
  // request 2026-11-29): no outline, no rounded button; a finger's 44px tall on a phone.
  for (const name of ["Open", "Change", "Remove link"]) {
    const button = linkMenu(page).getByRole("button", { name, exact: true });
    const look = await button.evaluate((el) => {
      const s = getComputedStyle(el);
      return { border: s.borderTopWidth, background: s.backgroundColor };
    });
    expect(look, name).toEqual({ border: "0px", background: "rgba(0, 0, 0, 0)" });
    const height = (await button.boundingBox())!.height;
    if (phone) expect(height, name).toBeGreaterThanOrEqual(44);
  }
  // The panel is Fennl's menu panel.
  const panel = await linkMenu(page).evaluate((el) => {
    const s = getComputedStyle(el);
    return { shadow: s.boxShadow, background: s.backgroundColor };
  });
  expect(panel.shadow).not.toBe("none");
  await expectAccessible(page);
  // ✕, Escape, typing and leaving close it; the cursor back on the link shows it again.
  await linkMenu(page).getByRole("button", { name: "Close" }).click();
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(ingredients).toBeFocused();
  // Elsewhere in the words (the same place again on a phone would be a double tap).
  await pressOn(page, crustLink(page), phone);
  await expect(linkMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(ingredients).toBeFocused();
  await tapOn(page, crustLink(page), phone);
  await expect(linkMenu(page)).toBeVisible();
  await leave(page);
  await expect(linkMenu(page)).toHaveCount(0);
  expectSameLayout(await layout(page), before, "card closed");
  // ⌘K on the link: its card, Open taking the focus. The tap lands first (on a busy phone the
  // key could otherwise reach the editor before the tap's cursor does).
  await tapOn(page, crustLink(page), phone);
  await expect(linkMenu(page)).toBeVisible();
  await expect(ingredients).toBeFocused();
  await linkKey(page);
  await expect(linkMenu(page).getByRole("button", { name: "Open" })).toBeFocused();

  // Open goes to the linked recipe; the draft keeps nothing new, and the editor comes back.
  await linkMenu(page).getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Flaky Pie Crust" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/recipes/${ids.crust}$`));
});

test("Remove link takes the link away, and Undo brings it back", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const links = box(page, "Ingredients").locator(".cm-le-linked");
  await crustLink(page).scrollIntoViewIfNeeded();
  await tapOn(page, crustLink(page), phone);
  await linkMenu(page).getByRole("button", { name: "Remove link" }).click();
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(links).toHaveCount(0);
  // Its words stay.
  expect(await boxText(box(page, "Ingredients"))).toContain("1 batch Flaky Pie Crust");
  await undo(page);
  await expect(links).toHaveCount(1);
  await redo(page);
  await expect(links).toHaveCount(0);
});

test("Change finds another recipe, ranked by the linked words, never one making a loop", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const before = await layout(page);
  await crustLink(page).scrollIntoViewIfNeeded();
  await tapOn(page, crustLink(page), phone);
  await linkMenu(page).getByRole("button", { name: "Change", exact: true }).click();
  const find = finder(page);
  await expect(find).toContainText("Find a recipe to link to “1 batch Flaky Pie Crust”");
  const search = find.getByRole("searchbox");
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute("placeholder", "Search your recipes");
  // Nothing typed: the 3 recipes whose titles best match the words (owner's choice 2026-12-07),
  // each a small card read out with its stars and time.
  const offered = find.getByRole("list", { name: "Recipes to link" }).getByRole("button");
  await expect(offered).toHaveCount(3);
  // The two Flaky Pie Crusts first (either may come first), told apart by their stars and time.
  const names = await matchNames(find);
  expect([...names.slice(0, 2).sort(), names[2]]).toEqual([
    "Flaky Pie Crust, 4 stars, 40 min",
    "Flaky Pie Crust, 5 stars, 1 hr 15 min, Favorite",
    "Pie Crust (all-butter), 1 hr 30 min",
  ]);
  // The one linked now is ringed.
  await expect(
    find.getByRole("button", { name: "Flaky Pie Crust, 5 stars, 1 hr 15 min, Favorite" }),
  ).toHaveAttribute("aria-current", "true");
  expectSameLayout(await layout(page), before, "finder open");
  await expectAccessible(page);
  // The Gravy uses this recipe, so linking it would go round in a circle.
  await search.fill("gravy");
  await expect(find).toContainText("Gravy already uses this recipe, so it can’t be linked here.");
  await search.fill("pancakes");
  await expect(find).toContainText("No recipe by that name.");
  await search.fill("butter");
  expect(await matchNames(find)).toEqual([
    "Pie Crust (all-butter), 1 hr 30 min",
    "Herb Butter, 10 min",
  ]);
  await offered.first().click();
  await expect(find).toHaveCount(0);
  // Back in the words on the link: its card shows the new recipe. A recipe with no cover shows
  // its first letter, as in the recipe list.
  await tapOn(page, crustLink(page), phone);
  await expect(linkedCard(page)).toContainText("Pie Crust (all-butter)");
  await expect(linkedCard(page).locator("span[aria-hidden='true']").first()).toHaveText("P");
  await page.keyboard.press("Escape");
  expectSameLayout(await layout(page), before, "changed");
  // One Undo step.
  await undo(page);
  await pressOn(page, crustLink(page), phone);
  await expect(linkedCard(page)).toContainText("Flaky Pie Crust");
  await expect(linkedCard(page)).toContainText("5 stars");
});

test("the finder's Show all recipes lists every recipe that can be linked, a page at a time", async ({
  page,
  context,
  baseURL,
}, info) => {
  const phone = info.project.name === "phone";
  ids = await seed(page, context, baseURL!, { more: 60 });
  await openEditor(page, ids.potPie);
  await crustLink(page).scrollIntoViewIfNeeded();
  await tapOn(page, crustLink(page), phone);
  await linkMenu(page).getByRole("button", { name: "Change", exact: true }).click();
  const find = finder(page);
  const offered = find.getByRole("list", { name: "Recipes to link" }).getByRole("button");
  // First what the words suggest, then Show all recipes, as plain words.
  await expect(offered).toHaveCount(3);
  const showAll = find.getByRole("button", { name: "Show all recipes" });
  expect(await showAll.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("0px");
  if (phone) expect((await showAll.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await showAll.click();
  // Every recipe but the pot pie itself and the Gravy (it uses the pot pie): 6 + 60, A to Z,
  // 50 at a time.
  await expect(find.getByRole("status")).toHaveText("All 66 recipes");
  await expect(offered).toHaveCount(50);
  await expect(offered.first()).toBeFocused();
  // Whole on the screen, clear of a phone's tab bar: the matches scroll.
  await expectClear(page, find);
  const names = await matchNames(find);
  // The two Flaky Pie Crusts come together, in either order.
  expect([names[0], ...names.slice(1, 3).sort(), ...names.slice(3, 6)]).toEqual([
    "Chicken Stock, 4 hr",
    "Flaky Pie Crust, 4 stars, 40 min",
    "Flaky Pie Crust, 5 stars, 1 hr 15 min, Favorite",
    "Herb Butter, 10 min",
    "Pie Crust (all-butter), 1 hr 30 min",
    "Roast Chicken, 1 hr 35 min",
  ]);
  expect(names).not.toContain("Gravy, 20 min");
  await find.getByRole("button", { name: "Show more" }).click();
  await expect(offered).toHaveCount(66);
  await expect(find.getByRole("button", { name: "Show more" })).toHaveCount(0);
  // Typing narrows the whole list.
  await find.getByRole("searchbox").fill("dinner 1");
  await expect(find.getByRole("status")).toHaveText("10 recipes with “dinner 1”");
  await expect(offered).toHaveCount(10);
  await find.getByRole("searchbox").fill("");
  await expect(find.getByRole("status")).toHaveText("All 66 recipes");
  await expectAccessible(page);
  await offered.nth(5).click();
  await expect(find).toHaveCount(0);
  await tapOn(page, crustLink(page), phone);
  await expect(linkedCard(page)).toContainText("Roast Chicken");
});

test("words matching no recipe show them all straight away", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const ingredients = box(page, "Ingredients");
  await pressOn(page, ingredients.locator(".cm-line", { hasText: "1 egg, beaten" }), phone);
  await selectWords(ingredients, "egg");
  await linkKey(page);
  const find = finder(page);
  await expect(find.getByRole("status")).toHaveText("All 6 recipes");
  await expect(find.getByRole("list", { name: "Recipes to link" }).getByRole("button")).toHaveCount(
    6,
  );
  await expect(find.getByRole("button", { name: "Show all recipes" })).toHaveCount(0);
});

test("a step's link card opens under the whole step, and its finder stays on the screen", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const directions = box(page, "Directions");
  const step = directions.locator(".cm-line", { hasText: "Roll out the Flaky Pie Crust" });
  const words = directions.locator(".cm-le-linked").first();
  await words.scrollIntoViewIfNeeded();
  await expect(async () => {
    const was = (await words.boundingBox())!.y;
    await page.waitForTimeout(100);
    expect((await words.boundingBox())!.y).toBe(was);
  }).toPass();
  await tapOn(page, words, phone);
  const line = (await step.boundingBox())!;
  const menu = (await linkMenu(page).boundingBox())!;
  expect(menu.y >= line.y + line.height - 1 || menu.y + menu.height <= line.y + 1).toBe(true);
  await linkMenu(page).getByRole("button", { name: "Change", exact: true }).click();
  const find = finder(page);
  await expect(find.getByRole("searchbox")).toBeFocused();
  const at = (await find.boundingBox())!;
  expect(at.y + at.height).toBeLessThanOrEqual(page.viewportSize()!.height);
});

test("on a short screen (a phone's keyboard up), the finder's search box and matches show", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 480 });
  await tapOn(page, crustLink(page), phone);
  await linkMenu(page).getByRole("button", { name: "Change", exact: true }).click();
  const find = finder(page);
  await find.getByRole("searchbox").fill("crust");
  const matches = find.getByRole("list", { name: "Recipes to link" });
  await expect(matches.getByRole("button")).toHaveCount(3);
  await expectClear(page, find);
  await expect(find.getByRole("searchbox")).toBeInViewport({ ratio: 1 });
  await expect(matches.getByRole("button").first()).toBeInViewport();
});

test("selected words link with the toolbar or ⌘K; with nothing selected the name is typed in", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const ingredients = box(page, "Ingredients");
  // A heading never links: ⌘K does nothing there.
  await pressOn(page, ingredients.locator(".cm-line", { hasText: "For the top:" }), phone);
  await linkKey(page);
  await expect(finder(page)).toHaveCount(0);
  // Words selected: the toolbar over them (under them on a phone), nothing moving.
  const before = await layout(page);
  await selectWords(ingredients, "chicken stock");
  await expect(tools(page)).toBeVisible();
  const words = (await ingredients
    .locator(".cm-line", { hasText: "2 cups chicken stock" })
    .boundingBox())!;
  const bar = (await tools(page).boundingBox())!;
  if (phone) expect(bar.y).toBeGreaterThanOrEqual(words.y + words.height / 2);
  else expect(bar.y + bar.height).toBeLessThanOrEqual(words.y + words.height / 2);
  expectSameLayout(await layout(page), before, "toolbar shown");
  await tools(page)
    .getByRole("button", { name: /Link to a recipe/ })
    .click();
  const find = finder(page);
  await expect(find.getByRole("searchbox")).toBeFocused();
  // Suggested from the selected words.
  expect(await matchNames(find)).toEqual(["Chicken Stock, 4 hr", "Roast Chicken, 1 hr 35 min"]);
  expectSameLayout(await layout(page), before, "finder open");
  await find.getByRole("button", { name: "Chicken Stock" }).click();
  await expect(find).toHaveCount(0);
  // Only those words are linked, and the cursor is back in them.
  await expect(wordLinks(ingredients)).toHaveText(["chicken stock"]);
  await expect(ingredients).toBeFocused();
  // A heading never links to a recipe: made one, the line's links go in the same Undo step.
  await press(page, "Control+b");
  await expect(wordLinks(ingredients)).toHaveCount(0);
  await undo(page);
  await expect(wordLinks(ingredients)).toHaveCount(1);
  await undo(page);
  await expect(wordLinks(ingredients)).toHaveCount(0);
  // An empty line: faint Heading and Link a recipe on it; Link types the chosen recipe's name,
  // linked (owner's idea 2026-12-07).
  await pressOn(page, ingredients.locator(".cm-line").nth(9), phone);
  await expect(emptyTool(ingredients, "heading")).toBeVisible();
  await tapOn(page, emptyTool(ingredients, "link"), phone);
  await finder(page).getByRole("button", { name: "Roast Chicken" }).click();
  await expect(wordLinks(ingredients)).toHaveText(["Roast Chicken"]);
  await expect(emptyTool(ingredients, "link")).toHaveCount(0);
  // In the middle of words, ⌘K too: the name goes where the cursor is, and typing carries on.
  await page.keyboard.type(", or ");
  await linkKey(page);
  await finder(page).getByRole("searchbox").fill("stock");
  await finder(page).getByRole("button", { name: "Chicken Stock" }).click();
  await page.keyboard.type(" if there's some");
  await expect(wordLinks(ingredients)).toHaveText(["Roast Chicken", "Chicken Stock"]);
  expect(await shownLines(ingredients)).toContain(
    "Roast Chicken, or Chicken Stock if there's some",
  );
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  await expectAccessible(page);
});

test("A blank line made a heading before anything is typed stays one once typed", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const ingredients = box(page, "Ingredients");
  await pressOn(page, ingredients.locator(".cm-line").nth(9), phone);
  await tapOn(page, emptyTool(ingredients, "heading"), phone);
  await expect(ingredients.locator(".cm-le-heading-hint")).toHaveText("Heading");
  await expect(emptyTool(ingredients, "heading")).toHaveCount(0);
  // No colon: a heading only because it was chosen, so the choice has to reach the recipe.
  await page.keyboard.type("Gravy");
  await expect(ingredients.locator(".cm-le-heading-hint")).toHaveCount(0);
  await expect(ingredients.locator(".cm-le-heading", { hasText: "Gravy" })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await expect(
    box(page, "Ingredients").locator(".cm-le-heading", { hasText: "Gravy" }),
  ).toBeVisible();
});

test("right-click offers Heading and the link's tools, with Cut, Copy and Paste", async ({
  page,
}, info) => {
  test.skip(info.project.name === "phone", "A computer's right-click.");
  const ingredients = box(page, "Ingredients");
  await crustLink(page).scrollIntoViewIfNeeded();
  await crustLink(page).click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Words" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    /^Heading/,
    "Open Flaky Pie Crust",
    "Change link…",
    "Remove link",
    "Cut",
    "Copy",
    "Paste",
  ]);
  await menu.getByRole("menuitem", { name: "Remove link" }).click();
  await expect(ingredients.locator(".cm-le-linked")).toHaveCount(0);
  await expect(ingredients).toBeFocused();
  // On words not linked: Link to a recipe.
  const egg = ingredients.getByText("1 egg, beaten");
  await egg.scrollIntoViewIfNeeded();
  await egg.click({ button: "right" });
  await expect(menu.getByRole("menuitem", { name: /Link to a recipe/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(ingredients).toBeFocused();
});

test("Notes: bold headings and links, but no numbers, times or ?", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const notes = box(page, "Notes");
  const marks = wordLinks(notes);
  // No step numbers, no "?", no times marked ("3 months", "overnight").
  await expect(notes.locator(".cm-le-heading, .cm-le-q, .cm-le-time, .cm-le-unsure")).toHaveCount(
    0,
  );
  await expect(marginOf(notes).locator(".cm-le-num")).toHaveCount(0);
  // A heading by its colon, once its line is left; nothing moves.
  await toEnd(page, notes);
  await press(page, "Enter", 2);
  await page.keyboard.type("Serving");
  const before = await layout(page);
  await page.keyboard.type(":");
  expectSameLayout(await layout(page), before, "colon typed");
  await press(page, "Enter");
  await expect(notes.locator(".cm-le-heading")).toHaveText(["Serving:"]);
  await page.keyboard.type("Serve with the gravy. Bake for 1 to 11/2 hours");
  await press(page, "ArrowUp");
  await expect(notes.locator(".cm-le-q, .cm-le-time, .cm-le-unsure")).toHaveCount(0);
  // Heading (⌘B) takes the colon away, and puts it back.
  await press(page, "Control+b");
  await expect(notes.locator(".cm-le-heading")).toHaveCount(0);
  expect(await boxText(notes)).toContain("\n\nServing\nServe with");
  await press(page, "Control+b");
  await expect(notes.locator(".cm-le-heading")).toHaveText(["Serving:"]);

  // A link on words of the last line.
  await pressOn(page, notes.locator(".cm-line", { hasText: "Serve with the gravy" }), phone);
  await selectWords(notes, "the gravy");
  await linkKey(page);
  const find = finder(page);
  // The Gravy uses the pot pie, so it's never offered; Show all lists the rest.
  await expect(find.getByRole("status")).toHaveText("All 6 recipes");
  await find.getByRole("searchbox").fill("stock");
  await find.getByRole("button", { name: "Chicken Stock" }).click();
  await expect(marks).toHaveText(["the gravy"]);
  // Lines typed above it: the link stays on its words.
  // To the box's very start: Home alone goes to the start of the row, and the first line wraps
  // on a phone.
  await notes.locator(".cm-line").first().click();
  await press(page, "Control+Home");
  await page.keyboard.type("Make ahead:");
  await press(page, "Enter");
  await expect(marks).toHaveText(["the gravy"]);
  await tapOn(page, marks.first(), phone);
  await expect(linkedCard(page)).toContainText("Chicken Stock");
  await page.keyboard.press("Escape");
  await expect(editorStatus(page)).toHaveText(DRAFT_SAVED);
  await expectAccessible(page);

  // Done: on the recipe page, the heading bold and the linked recipe named after its line.
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Chicken Pot Pie" })).toBeVisible();
  const section = page.getByRole("region", { name: "Notes" });
  await expect(section.locator("strong")).toHaveText(["Make ahead:", "Serving:"]);
  const link = section.getByRole("link", { name: "the gravy" });
  await expect(link).toHaveAttribute("href", `/recipes/${ids.stock}`);
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "Chicken Stock" })).toBeVisible();
});

test(
  "a paste keeps one blank line where it had several, in one Undo step",
  { tag: "@desktopOnly" },
  async ({ page }) => {
    const ingredients = box(page, "Ingredients");
    await toEnd(page, ingredients);
    await press(page, "Enter");
    await press(page, "Enter");
    await paste(page, "\n\nFor the gravy:\n1 cup stock\n\n\n\n2 Tbsp flour");
    await expect
      .poll(async () => (await shownLines(ingredients)).slice(-6))
      .toEqual(["1 egg, beaten", "", "For the gravy:", "1 cup stock", "", "2 Tbsp flour"]);
    await undo(page);
    // Back to the two blank lines typed before it.
    await expect
      .poll(async () => (await shownLines(ingredients)).slice(-3))
      .toEqual(["1 egg, beaten", "", ""]);
    // In Notes a paste keeps its blank lines.
    await toEnd(page, box(page, "Notes"));
    await paste(page, "\n\n\nServe with a green salad.");
    await expect
      .poll(() => boxText(box(page, "Notes")))
      .toMatch(/gravy\.\n\n\nServe with a green salad\.$/u);
  },
);

test("a word being composed (phone keyboards) is drawn only once it's finished", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Composition is sent through Chromium's own tools.");
  const directions = box(page, "Directions");
  await toEnd(page, directions);
  await press(page, "Enter");
  const cdp = await page.context().newCDPSession(page);
  const compose = async (word: string) => {
    for (let i = 1; i <= word.length; i++) {
      await cdp.send("Input.imeSetComposition", {
        text: word.slice(0, i),
        selectionStart: i,
        selectionEnd: i,
      });
    }
  };
  await compose("Sauce:");
  const sauce = directions.locator(".cm-line", { hasText: "Sauce:" });
  await expect(sauce).toHaveCount(1);
  await page.waitForTimeout(150);
  await expect(sauce).not.toHaveClass(/cm-le-heading/);
  await cdp.send("Input.insertText", { text: "Sauce:" });
  // Bold once the line is left (owner's request 2026-12-07).
  await press(page, "Enter");
  await expect(sauce).toHaveClass(/cm-le-heading/);
  for (const [word, commit] of [
    ["Simmer", "Simmer "],
    ["for", "for "],
    ["5", "5 "],
    ["minutes", "minutes "],
    ["teh", "the "],
    ["sauce", "sauce."],
  ]) {
    await compose(word!);
    await cdp.send("Input.insertText", { text: commit! });
  }
  expect((await shownLines(directions)).slice(-2)).toEqual([
    "Sauce:",
    "Simmer for 5 minutes the sauce.",
  ]);
  await expect(directions.locator(".cm-le-time", { hasText: "5 minutes" })).toHaveCount(1);
});

test(
  "editing paused: the boxes can't be typed in, and say so",
  { tag: "@desktopOnly" },
  async ({ page, context }, info) => {
    test.skip(info.project.name === "phone", "The same on a phone.");
    // A free account (no offline editing) with no connection.
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(
      page.getByText("Editing is paused until this device is back online"),
    ).toBeVisible();
    for (const name of ["Ingredients", "Directions", "Notes"] as const) {
      await expect(box(page, name)).toHaveAttribute("aria-readonly", "true");
    }
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(box(page, "Ingredients")).not.toHaveAttribute("aria-readonly", "true");
  },
);

// A speed check: CI runs it alone, after the other tests (@alone, browser-tests.yml).
test(
  "typing stays quick on a long recipe with a slow processor",
  { tag: ["@alone", "@desktopOnly"] },
  async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "Measured once, on a computer slowed down 4 times.");
    const directions = box(page, "Directions");
    await toEnd(page, directions);
    await press(page, "Control+a");
    const lines = Array.from({ length: 60 }, (_, i) =>
      i % 12 === 0
        ? `Part ${i / 12 + 1}:`
        : `Step ${i}: stir in 1 cup stock and simmer for ${i} minutes, then season to taste.`,
    ).join("\n");
    await paste(page, lines);
    await press(page, "Control+End");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.evaluate(() => {
      const w = window as unknown as { keyDelays: number[] };
      w.keyDelays = [];
      document.addEventListener(
        "keydown",
        () => {
          const start = performance.now();
          requestAnimationFrame(() => {
            const channel = new MessageChannel();
            channel.port1.onmessage = () => w.keyDelays.push(performance.now() - start);
            channel.port2.postMessage(0);
          });
        },
        true,
      );
    });
    await page.keyboard.type(" Then rest the pot for 10 minutes and serve it with bread.", {
      delay: 30,
    });
    await page.waitForTimeout(300);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    const delays = await page.evaluate(() =>
      (window as unknown as { keyDelays: number[] }).keyDelays.slice().sort((a, b) => a - b),
    );
    const at = (p: number) => delays[Math.min(delays.length - 1, Math.floor(p * delays.length))]!;
    const p50 = at(0.5);
    const p95 = at(0.95);
    console.log(
      `Typing in the editor, CPU slowed 4x, 60 lines: p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`,
    );
    expect(delays.length).toBeGreaterThan(40);
    expect(p95).toBeLessThan(100);
  },
);

test("the note card: a heading and a link in a signed note, shown on the recipe page", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  await page.goto(`/recipes/${ids.potPie}`);
  const section = page.getByRole("region", { name: "Notes" });
  await section.getByRole("button", { name: "Add a note" }).click();
  const note = page.getByRole("textbox", { name: "Your note" });
  await expect(note).toBeFocused();
  // The same box: a faint "Write a note…", a heading by its colon, and links on words.
  await expect(note).toHaveAttribute("aria-placeholder", "Write a note…");
  await page.keyboard.type("Next time:");
  await press(page, "Enter");
  await expect(note.locator(".cm-le-heading")).toHaveText(["Next time:"]);
  await page.keyboard.type("Serve it with the herb butter on top.");
  const card = page.locator("form").filter({ has: note });
  await selectWords(note, "the herb butter");
  await linkKey(page);
  const find = finder(page);
  expect(await matchNames(find)).toEqual([
    "Herb Butter, 10 min",
    "Pie Crust (all-butter), 1 hr 30 min",
  ]);
  await find.getByRole("button", { name: "Show all recipes" }).click();
  await expect(find.getByRole("status")).toHaveText("All 6 recipes");
  await find.getByRole("button", { name: "Herb Butter, 10 min" }).click();
  await expect(wordLinks(note)).toHaveText(["the herb butter"]);
  // Undo and Redo in the box: the link, then the words.
  await press(page, "Control+z");
  await expect(wordLinks(note)).toHaveCount(0);
  await press(page, "Control+Shift+Z");
  await expect(wordLinks(note)).toHaveCount(1);
  await expectAccessible(page);

  // Open from the link's card: the page asks first, as the note isn't saved.
  await tapOn(page, wordLinks(note), phone);
  await linkMenu(page).getByRole("button", { name: "Open" }).click();
  const ask = page.getByRole("dialog", { name: "Save the note before leaving?" });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Keep writing" }).click();
  // Ctrl+Enter adds it (on a computer: an Android phone's keyboard sends Enter alone).
  if (phone) await card.getByRole("button", { name: "Add note" }).click();
  else {
    await note.click();
    await press(page, "Control+Enter");
  }
  await expect(note).toHaveCount(0);
  const signed = section.getByRole("listitem").last();
  await expect(signed.locator("strong")).toHaveText("Next time:");
  await expect(signed).toContainText("Serve it with the herb butter on top.");
  const link = signed.getByRole("link", { name: "the herb butter" });
  await expect(link).toHaveAttribute("href", `/recipes/${ids.herbButter}`);

  // Edit it again: the link is there; Escape closes the card, nothing changed.
  await signed.getByRole("button", { name: /Edit/ }).click();
  await expect(page.getByRole("textbox", { name: "Your note" })).toBeFocused();
  await expect(wordLinks(page.getByRole("textbox", { name: "Your note" }))).toHaveCount(1);
  await press(page, "Escape");
  await expect(page.getByRole("textbox", { name: "Your note" })).toHaveCount(0);

  // The recipe's own note can link too.
  await section.getByRole("button", { name: /Edit the recipe’s note/ }).click();
  const own = page.getByRole("textbox", { name: "The recipe's note" });
  await expect(own).toBeFocused();
  await own.locator(".cm-line", { hasText: "leftover chicken and gravy" }).click();
  await selectWords(own, "gravy");
  await linkKey(page);
  await finder(page).getByRole("searchbox").fill("stock");
  await finder(page).getByRole("button", { name: "Chicken Stock, 4 hr" }).click();
  await page
    .locator("form")
    .filter({ has: own })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(own).toHaveCount(0);
  await expect(section.getByRole("listitem").first().getByRole("link")).toHaveText("gravy");
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "Herb Butter" })).toBeVisible();
});

// --- While the box's file loads ------------------------------------------------------------------

/**
 * Holds back the boxes' file (CodeMirror, fetched the first time a box shows) until `release()`,
 * as a slow phone or connection would, so the stand-in shows meanwhile.
 */
async function holdBoxFile(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/assets\/ListEditor-[\w-]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

/**
 * Everything in the boxes inside `scope` and what's below them, from the top of `scope`: each box's
 * size, each line's place and size, the step numbers in the margin, the linked words, the "?"s, and
 * where `scope` ends; rounded to half a pixel.
 */
const stillLayout = (page: Page, scope: string) =>
  page.evaluate((scope) => {
    const around = document.querySelector(scope)!.getBoundingClientRect();
    const half = (n: number) => Math.round(n * 2) / 2;
    const place = (el: Element) => {
      const r = el.getBoundingClientRect();
      return [half(r.left - around.left), half(r.top - around.top), half(r.width), half(r.height)];
    };
    const seen = (el: Element) => el.checkVisibility({ visibilityProperty: true });
    return {
      boxes: [...document.querySelectorAll(`${scope} div[data-list]`)].map((wrap) => ({
        kind: wrap.getAttribute("data-list"),
        box: place(wrap.firstElementChild!),
        lines: [...wrap.querySelectorAll(".cm-line")].map((line) => ({
          text: line.textContent,
          heading: line.classList.contains("cm-le-heading"),
          at: place(line),
        })),
        numbers: [...wrap.querySelectorAll(".cm-le-num")]
          .filter(seen)
          .map((n) => ({ n: n.textContent, at: place(n) })),
        links: [...wrap.querySelectorAll(".cm-le-linked")].filter(seen).map(place),
        questions: [...wrap.querySelectorAll(".cm-le-q")].map(place),
      })),
      end: half(around.height),
    };
  }, scope);

/**
 * The same layout, to within half a pixel: the stand-in's words are one run of text where the box
 * splits them at its marks, which can round a place the other way.
 */
function expectSameStill(now: unknown, was: unknown, at = "layout") {
  if (typeof was === "number" && typeof now === "number") {
    expect(Math.abs(now - was), at).toBeLessThanOrEqual(0.5);
  } else if (Array.isArray(was) && Array.isArray(now)) {
    expect(now.length, `${at} length`).toBe(was.length);
    was.forEach((w, i) => expectSameStill(now[i], w, `${at}[${i}]`));
  } else if (was && typeof was === "object" && now && typeof now === "object") {
    for (const key of Object.keys(was)) {
      expectSameStill(
        (now as Record<string, unknown>)[key],
        (was as Record<string, unknown>)[key],
        `${at}.${key}`,
      );
    }
  } else expect(now, at).toEqual(was);
}

test.describe("while the box's file loads", () => {
  // The app's own offline copy would hand the page the file without asking the network.
  test.use({ serviceWorkers: "block" });

  test("the words show as the boxes will show them, so nothing moves when they arrive", async ({
    page,
  }) => {
    // U29 (owner's rule 2026-11-30): the editor opened afresh, as on a slow phone or connection.
    let release = await holdBoxFile(page);
    await page.goto(`/recipes/${ids.potPie}/edit`);
    const waiting = page.locator('[data-list][aria-busy="true"]');
    await expect(waiting).toHaveCount(3);
    await expect(page.locator(".cm-editor")).toHaveCount(0);
    // The page around them settles (its fonts, and whatever else would move it whether or not the
    // boxes do).
    await page.evaluate(() => document.fonts.ready);
    const form = "article form";
    let before = await stillLayout(page, form);
    await expect(async () => {
      await page.waitForTimeout(300);
      const now = await stillLayout(page, form);
      const settled = JSON.stringify(now) === JSON.stringify(before);
      before = now;
      expect(settled, "the page settled before the boxes arrived").toBe(true);
    }).toPass({ timeout: 10_000 });
    // The stand-in draws what the box does: step numbers, linked words, headings and the "?".
    const [ingredients, directions, notes] = before.boxes;
    expect(directions!.numbers.map((n) => n.n)).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(ingredients!.links).toHaveLength(1);
    expect(directions!.links).toHaveLength(1);
    expect(directions!.questions).toHaveLength(1);
    expect(ingredients!.lines.filter((l) => l.heading).map((l) => l.text)).toEqual([
      "For the filling:",
      "For the top:",
    ]);
    expect(notes!.lines).toHaveLength(3);
    const categories = page.locator("#recipe-categories-title");
    const pageTop = (target: Locator) =>
      target.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    const categoriesAt = await pageTop(categories);
    // The browser's own measure of things moving, from here on (the frame's sync status left
    // out: it changes width as it changes).
    await page.evaluate(() => {
      const w = window as unknown as { fennlShifts: number };
      w.fennlShifts = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as {
          value: number;
          sources?: { node?: Node | null }[];
        }[]) {
          const moved = (entry.sources ?? []).some((source) => {
            const node = source.node;
            const el = node instanceof Element ? node : (node?.parentElement ?? null);
            return !el?.closest("[data-held-notices], [data-sync-status]");
          });
          if (moved || !entry.sources?.length) w.fennlShifts += entry.value;
        }
      }).observe({ type: "layout-shift" });
    });

    release();
    await expect(page.locator(".cm-editor")).toHaveCount(3);
    await expect(waiting).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(
      await page.evaluate(() => (window as unknown as { fennlShifts: number }).fennlShifts),
      "the page's layout shifts as the boxes arrived",
    ).toBe(0);
    // CodeMirror places a box's margin by its guess at the lines' heights until the box is first on
    // the screen (a phone's Directions and Notes are further down): each is seen first, as a person
    // scrolling down would see it, and then everything is where the stand-in had it.
    for (const editor of await page.locator(".cm-editor").all()) {
      await editor.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
    }
    expectSameStill(await stillLayout(page, form), before);
    expect(await pageTop(categories), "the Categories heading").toBe(categoriesAt);

    // The note card on the recipe's page (a box with no frame of its own), opened afresh too.
    release = await holdBoxFile(page);
    await page.goto(`/recipes/${ids.potPie}`);
    await page
      .getByRole("region", { name: "Notes" })
      .getByRole("button", { name: /Edit the recipe’s note/ })
      .click();
    await expect(waiting).toHaveCount(1);
    const card = "article section form";
    const was = await stillLayout(page, card);
    expect(was.boxes[0]!.lines).toHaveLength(3);
    release();
    await expect(page.getByRole("textbox", { name: "The recipe's note" })).toBeFocused();
    await page.waitForTimeout(300);
    expectSameStill(await stillLayout(page, card), was);
  });
});

test("a step that's only a link has no number, in the box and on the recipe page", async ({
  page,
}) => {
  const directions = box(page, "Directions");
  await toEnd(page, directions);
  await press(page, "Enter");
  await page.keyboard.type("Also recommended:");
  await press(page, "Enter");
  // Nothing selected: ⌘K types the recipe's name, linked: a line that's only a link.
  await linkKey(page);
  await finder(page).getByRole("searchbox").fill("stock");
  await finder(page).getByRole("button", { name: "Chicken Stock" }).click();
  await expect(numbers(directions)).toHaveText(["1", "2", "3", "4", "5", "6"]);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  const steps = page.getByRole("region", { name: "Directions" });
  await expect(steps.getByRole("heading", { name: "Also recommended:" })).toBeVisible();
  await expect(steps.getByRole("link", { name: "Chicken Stock" })).toBeVisible();
  await expect(steps.locator("li[id^=step-]")).toHaveCount(6);
});
