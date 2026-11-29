import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

// U28: the editor test page (/editor-trial), the Ingredients and Directions boxes on CodeMirror.
// No sign-in; nothing is saved. Runs as a computer and as a phone (an Android phone's keyboard
// sends Enter and Backspace differently, and a finger taps). Nothing in either box, or below
// them, moves while editing except what typing itself does (owner's choices 2026-11-29).
test.use({ storageState: { cookies: [], origins: [] } });

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const box = (page: Page, name: "Ingredients" | "Directions") => page.getByRole("textbox", { name });

/** The box's lines as shown (without the "?" marks). */
const shownLines = (editor: Locator) =>
  editor.evaluate((el) =>
    [...el.querySelectorAll(".cm-line")].map((line) => {
      const copy = line.cloneNode(true) as HTMLElement;
      copy.querySelectorAll(".cm-le-q").forEach((q) => q.remove());
      return copy.textContent ?? "";
    }),
  );

/** The box's text as the page's session holds it, every blank line included. */
const boxText = (editor: Locator) =>
  editor.evaluate((el) => {
    const text = el.closest("[data-text]")?.getAttribute("data-text");
    if (text == null) throw new Error("No text on the box's section");
    return text;
  });

/**
 * Where every line of both boxes is on the page, how tall each box is, and where the heading
 * after the boxes ("Things to try") is: measured from the top of the page, so scrolling to the
 * cursor doesn't count as moving.
 */
const layout = (page: Page) =>
  page.evaluate(() => {
    const y = window.scrollY;
    return {
      boxes: [...document.querySelectorAll(".cm-editor")].map((editor) => ({
        height: editor.getBoundingClientRect().height,
        tops: [...editor.querySelectorAll(".cm-line")].map(
          (l) => l.getBoundingClientRect().top + y,
        ),
      })),
      after: document.getElementById("trial-try")!.getBoundingClientRect().top + y,
    };
  });

type Layout = Awaited<ReturnType<typeof layout>>;

/** The same layout, to half a pixel (rounding). */
function expectSameLayout(after: Layout, before: Layout, when = "") {
  expect(Math.abs(after.after - before.after), `${when} Things to try`).toBeLessThanOrEqual(0.5);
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

/** A click on a computer, a tap on a phone, a little way into the line. */
async function pressOn(page: Page, target: Locator, phone: boolean) {
  const b = (await target.boundingBox())!;
  const [x, y] = [b.x + Math.min(20, b.width / 2), b.y + b.height / 2];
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

/** Out of both boxes. */
const leave = (page: Page) => page.getByRole("heading", { level: 1 }).click();

const numbers = (editor: Locator) =>
  editor.locator("xpath=..").locator(".cm-gutterElement:visible .cm-le-num:not(.cm-le-faint)");

test.beforeEach(async ({ page }) => {
  await page.goto("/editor-trial");
  await expect(page.getByRole("heading", { level: 1, name: "Editor test" })).toBeVisible();
});

test("shows the example recipe as Fennl reads it", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  const directions = box(page, "Directions");
  await expect(ingredients.locator(".cm-le-heading")).toHaveText([
    "For the filling:",
    "For the top:",
  ]);
  await expect(directions.locator(".cm-le-heading")).toHaveText(["Make the filling:", "Bake:"]);
  // The three parts Fennl can't read: underlined, with a "?" at the end of the line.
  await expect(ingredients.locator(".cm-le-unsure")).toHaveText(["2", "1", "1 spoonful"]);
  await expect(directions.locator(".cm-le-unsure")).toHaveText(["1 to 11/2 hours"]);
  await expect(ingredients.locator(".cm-le-q")).toHaveCount(2);
  await expect(directions.locator(".cm-le-q")).toHaveCount(1);
  // Times tinted; step numbers carry on after the blank line and the heading.
  await expect(directions.locator(".cm-le-time")).toHaveText([
    "8 minutes",
    "1 minute",
    "18 minutes",
    "25 to 30 minutes",
  ]);
  await expect(numbers(directions)).toHaveText(["1", "2", "3", "4", "5", "6"]);
  await expectAccessible(page);
});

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
  const texts = [await boxText(ingredients), await boxText(directions)];
  const start = await layout(page);
  const same = async (when: string) => {
    await page.waitForTimeout(100);
    expectSameLayout(await layout(page), start, when);
  };

  // Tabbing in from the button before the box, then out again.
  await page.getByRole("button", { name: "Start again" }).focus();
  await page.keyboard.press("Tab");
  await expect(ingredients).toBeFocused();
  await same("tabbed in");
  await leave(page);
  await expect(ingredients).not.toBeFocused();
  await same("left");

  // Words, a blank line, a heading and a line with a "?" in each box, in and out of each box.
  const targets = [
    [ingredients, ingredients.locator(".cm-line", { hasText: "1 medium onion" }), "words"],
    [ingredients, ingredients.locator(".cm-line").nth(9), "blank"],
    [ingredients, ingredients.locator(".cm-line", { hasText: "For the top:" }), "heading"],
    [ingredients, ingredients.locator(".cm-line", { hasText: "Dijon mustard" }), "?"],
    [directions, directions.locator(".cm-line", { hasText: "Heat the oven" }), "words"],
    [directions, directions.locator(".cm-line").nth(4), "blank"],
    [directions, directions.locator(".cm-line", { hasText: /^Bake:$/u }), "heading"],
    [directions, directions.locator(".cm-line", { hasText: "Let it cool" }), "?"],
    [ingredients, ingredients.locator(".cm-line").nth(14), "blank"],
  ] as const;
  for (const [editor, line, kind] of targets) {
    await line.scrollIntoViewIfNeeded();
    await pressOn(page, line, phone);
    await expect(editor).toBeFocused();
    await expect.poll(() => cursorOn(line)).toBe(true);
    // Back on a line Fennl can't read without typing: its "?" stays, to tap.
    if (kind === "?") await expect(line.locator(".cm-le-q")).toBeVisible();
    await same(`on ${kind}`);
  }
  await leave(page);
  await same("left again");

  // Through every line of each box with the arrow keys (blank lines and headings included).
  for (const editor of [ingredients, directions]) {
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
  expect([await boxText(ingredients), await boxText(directions)]).toEqual(texts);
});

test("a heading turns bold as its colon is typed, and nothing moves when the line is left", async ({
  page,
}) => {
  const ingredients = box(page, "Ingredients");
  await ingredients.getByText("2 carrots, peeled and sliced").click();
  await press(page, "End");
  await press(page, "Enter");
  await page.keyboard.type("Vegetables");
  const before = await layout(page);
  await page.keyboard.type(":");
  const heading = ingredients.locator(".cm-line", { hasText: /^Vegetables:$/u });
  await expect(heading).toHaveClass(/cm-le-heading/);
  expectSameLayout(await layout(page), before, "colon typed");
  // Off the line, up and down, and out of the box: no line above or below it moves.
  await press(page, "ArrowDown");
  expectSameLayout(await layout(page), before, "line below");
  await press(page, "ArrowUp", 2);
  expectSameLayout(await layout(page), before, "line above");
  await leave(page);
  await page.waitForTimeout(100);
  expectSameLayout(await layout(page), before, "box left");

  // The Heading button (and Ctrl+B) makes a line plain for good, and a heading again.
  await heading.click();
  await expect(page.getByRole("button", { name: "Heading" }).first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Heading" }).first().click();
  await expect(heading).not.toHaveClass(/cm-le-heading/);
  await expect(page.getByRole("button", { name: "Heading" }).first()).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await press(page, "Control+b");
  await expect(heading).toHaveClass(/cm-le-heading/);
  expectSameLayout(await layout(page), before, "Heading button");
  // Its words never change.
  expect((await shownLines(ingredients)).slice(3, 5)).toEqual([
    "2 carrots, peeled and sliced",
    "Vegetables:",
  ]);
});

test("Enter twice makes two full-size blank lines, and they stay as typed", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  const one = await oneLine(page);
  await ingredients.getByText("1 cup frozen peas").click();
  await press(page, "End");
  const before = await layout(page);
  await press(page, "Enter", 2);
  await expect
    .poll(async () => (await shownLines(ingredients)).slice(11, 15))
    .toEqual(["1 cup frozen peas", "", "", "1 tsp fresh thyme leaves"]);
  const blanks = [ingredients.locator(".cm-line").nth(12), ingredients.locator(".cm-line").nth(13)];
  for (const line of blanks) {
    expect(Math.abs((await line.boundingBox())!.height - one)).toBeLessThanOrEqual(0.5);
  }
  await expect.poll(() => cursorOn(blanks[1]!)).toBe(true);
  // The lines above don't move.
  const typed = await layout(page);
  typed.boxes[0]!.tops.slice(0, 12).forEach((top, n) => {
    expect(Math.abs(top - before.boxes[0]!.tops[n]!), `line ${n + 1}`).toBeLessThanOrEqual(0.5);
  });
  // Leaving the line, then the box: they stay full size, and nothing moves.
  await press(page, "ArrowDown");
  expectSameLayout(await layout(page), typed, "line left");
  await leave(page);
  await page.waitForTimeout(100);
  expectSameLayout(await layout(page), typed, "box left");
  for (const line of blanks) {
    expect(Math.abs((await line.boundingBox())!.height - one)).toBeLessThanOrEqual(0.5);
  }
  expect(await boxText(ingredients)).toContain("1 cup frozen peas\n\n\n1 tsp fresh thyme");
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

test("Alt+↑ and Alt+↓ move the line the cursor is on", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  await toEnd(page, ingredients);
  // Each move is read out, a second one the same way too.
  await page.evaluate(() => {
    const said: string[] = [];
    (window as unknown as { said: string[] }).said = said;
    const live = [...document.querySelectorAll("[aria-live]")].find(
      (el) => el.classList.contains("visually-hidden") && !el.hasAttribute("data-testid"),
    )!;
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
});

test("a drag that starts outside the box picks the words it crossed", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "a mouse's drag");
  const ingredients = box(page, "Ingredients");
  const from = (await ingredients
    .locator(".cm-line", { hasText: "3 cups shredded" })
    .boundingBox())!;
  const to = (await ingredients.locator(".cm-line", { hasText: "1 egg, beaten" }).boundingBox())!;
  await page.mouse.move(from.x + 1, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 30, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  const selected = await page.evaluate(() => getSelection()?.toString() ?? "");
  expect(selected).toMatch(/^3 cups shredded/u);
  expect(selected).toMatch(/\n1 eg$/u);
});

test("step numbers carry on after a blank line, and an empty step shows its next number", async ({
  page,
}) => {
  const directions = box(page, "Directions");
  // The blank line between step 3 and "Bake:".
  await directions.locator(".cm-line").nth(4).click();
  await expect(directions.locator("xpath=..").locator(".cm-le-faint")).toHaveText("4");
  await page.keyboard.type("Let it rest.");
  await expect(directions.locator("xpath=..").locator(".cm-le-faint")).toHaveCount(0);
  await expect(numbers(directions)).toHaveText(["1", "2", "3", "4", "5", "6", "7"]);
});

test("a time is tinted once its last word is finished", async ({ page }) => {
  const directions = box(page, "Directions");
  await toEnd(page, directions);
  await page.keyboard.type(" Chill for 20 minu");
  await expect(directions.locator(".cm-le-time", { hasText: "20" })).toHaveCount(0);
  await page.keyboard.type("tes");
  await expect(directions.locator(".cm-le-time", { hasText: "20" })).toHaveCount(0);
  await page.keyboard.type(".");
  await expect(directions.locator(".cm-le-time", { hasText: "20" })).toHaveText("20 minutes");
});

test("the ? opens its note only when tapped, floating, and nothing moves", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const ingredients = box(page, "Ingredients");
  const tap = async (target: Locator) => {
    const b = (await target.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    if (phone) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  const before = await layout(page);
  const note = page.getByRole("dialog", { name: "What Fennl couldn't read" });
  await tap(ingredients.locator(".cm-le-q").first());
  await expect(note).toContainText("Fennl can't tell what “2” and “1” measure.");
  await expect(note).toContainText("Written as “2 Tbsp for the pan, 1 Tbsp for the crust”");
  expectSameLayout(await layout(page), before, "note open");
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(note).toHaveCount(0);
  await tap(ingredients.locator(".cm-le-q").nth(1));
  await expect(note).toContainText("Fennl doesn't know how much a spoonful is.");
  await note.getByRole("button", { name: "Close" }).click();
  await expect(note).toHaveCount(0);
  await tap(ingredients.locator(".cm-le-q").nth(1));
  await expect(note).toBeVisible();
  await leave(page);
  await expect(note).toHaveCount(0);
  expectSameLayout(await layout(page), before, "note closed");

  // The cursor on the line: no note shows, the underline and the "?" stay, and a screen reader
  // hears the note's words (from a region that takes no space).
  await ingredients.getByText("Dijon mustard").click();
  const spoken = page.getByTestId("ingredients-line-note");
  await expect(spoken).toContainText("Fennl doesn't know how much a spoonful is.");
  await expect(spoken).toHaveAttribute("aria-live", "polite");
  await expect(spoken).toHaveClass(/visually-hidden/);
  expect((await spoken.boundingBox())?.height ?? 0).toBeLessThanOrEqual(1);
  await expect(note).toHaveCount(0);
  await expect(ingredients.locator(".cm-le-q")).toHaveCount(2);
  await expect(ingredients.locator(".cm-le-unsure", { hasText: "1 spoonful" })).toHaveCount(1);
  expectSameLayout(await layout(page), before, "cursor on the line");
  // Its "?" opens the note from there too; typing on the line closes it with the "?".
  await tap(ingredients.locator(".cm-le-q").nth(1));
  await expect(note).toContainText("Fennl doesn't know how much a spoonful is.");
  expectSameLayout(await layout(page), before, "note open from the line");
  // Typing on it: no underline, no "?", no note, nothing read out, until the line is left.
  await press(page, "End");
  await page.keyboard.type(" (or more)");
  await expect(note).toHaveCount(0);
  await expect(ingredients.locator(".cm-le-unsure", { hasText: "1 spoonful" })).toHaveCount(0);
  await expect(ingredients.locator(".cm-le-q")).toHaveCount(1);
  await expect(spoken).toBeEmpty();
  await press(page, "ArrowDown");
  await expect(ingredients.locator(".cm-le-unsure", { hasText: "1 spoonful" })).toHaveCount(1);
  await expect(ingredients.locator(".cm-le-q")).toHaveCount(2);
});

test("Alt+/ opens the note on the cursor's line, and the cursor stays", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  const note = page.getByRole("dialog", { name: "What Fennl couldn't read" });
  await ingredients.getByText("Dijon mustard").click();
  const before = await layout(page);
  await press(page, "Alt+/");
  await expect(note).toContainText("Fennl doesn't know how much a spoonful is.");
  await expect(ingredients).toBeFocused();
  expectSameLayout(await layout(page), before, "note open");
  await press(page, "Escape");
  await expect(note).toHaveCount(0);
  await expect(ingredients).toBeFocused();
  // On a line with nothing to explain, the key opens nothing.
  await ingredients.getByText("1 medium onion").click();
  await press(page, "Alt+/");
  await expect(note).toHaveCount(0);
  expect(await boxText(ingredients)).not.toContain("÷");
});

test("the note opens above its ? when the screen has no room below", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  const q = ingredients.locator(".cm-le-q").nth(1);
  const size = page.viewportSize()!;
  const at = (await q.boundingBox())!;
  // The "?" near the bottom of a short screen.
  await page.setViewportSize({ width: size.width, height: Math.ceil(at.y + at.height + 40) });
  const before = await layout(page);
  await q.dispatchEvent("click");
  const note = page.getByRole("dialog", { name: "What Fennl couldn't read" });
  await expect(note).toBeVisible();
  const shown = (await note.boundingBox())!;
  const seen = await page.evaluate(() => window.visualViewport?.height ?? window.innerHeight);
  expect(shown.y).toBeGreaterThanOrEqual(0);
  expect(shown.y + shown.height).toBeLessThanOrEqual(seen);
  expect(shown.y + shown.height).toBeLessThanOrEqual((await q.boundingBox())!.y);
  expectSameLayout(await layout(page), before, "note open");
});

test("with a mouse, the lines next to a ? stay clickable", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "A finger gets the whole 44px to tap");
  const ingredients = box(page, "Ingredients");
  const q = (await ingredients.locator(".cm-le-q").nth(1).boundingBox())!;
  await page.mouse.click(q.x + q.width / 2, q.y - 4);
  await expect(page.getByRole("dialog", { name: "What Fennl couldn't read" })).toHaveCount(0);
  await expect(ingredients).toBeFocused();
});

test("typing on the ?'s line keeps its place, so nothing wraps or moves", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  // Every line with words is a whole number of lines tall (a long one wraps), "?" or not.
  const heights = await ingredients
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines.filter((l) => l.textContent).map((l) => l.getBoundingClientRect().height),
    );
  const one = Math.min(...heights);
  for (const h of heights) {
    expect(Math.abs(h / one - Math.round(h / one)), JSON.stringify(heights)).toBeLessThan(0.02);
  }
  const rect = (el: Element) => {
    const r = el.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height];
  };
  const q = await ingredients.locator(".cm-le-q").nth(1).evaluate(rect);
  const before = await layout(page);
  await ingredients.getByText("Dijon mustard").click();
  await press(page, "End");
  // A letter typed and taken back: the line's words are as they were, still being typed on.
  await page.keyboard.type("s");
  await press(page, "Backspace");
  await expect(ingredients.locator(".cm-le-q")).toHaveCount(1);
  const held = await ingredients.locator(".cm-le-q-held").evaluate(rect);
  held.forEach((v, i) => expect(Math.abs(v - q[i]!)).toBeLessThanOrEqual(0.5));
  expectSameLayout(await layout(page), before, "typing");
  await press(page, "ArrowUp");
  await expect(ingredients.locator(".cm-le-q")).toHaveCount(2);
  expectSameLayout(await layout(page), before, "left");
});

test("a tap where another ? is opens its note, even under the open one", async ({ page }, info) => {
  const ingredients = box(page, "Ingredients");
  const tap = async (target: Locator) => {
    const b = (await target.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    if (info.project.name === "phone") await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  await tap(ingredients.locator(".cm-le-q").first());
  const note = page.getByRole("dialog", { name: "What Fennl couldn't read" });
  await expect(note).toContainText("“2” and “1”");
  await expect(ingredients.locator(".cm-le-q").first()).toHaveAttribute("aria-expanded", "true");
  // ✕ is a finger's width to tap.
  const close = note.getByRole("button", { name: "Close" });
  const area = await close.evaluate((el) => {
    const after = getComputedStyle(el, "::after");
    const grow = -parseFloat(after.top || "0");
    return el.getBoundingClientRect().width + 2 * Math.max(0, grow);
  });
  expect(area).toBeGreaterThanOrEqual(44);
  await tap(ingredients.locator(".cm-le-q").nth(1));
  await expect(note).toContainText("a spoonful");
});

test("Undo and Redo go through the page's own steps", async ({ page }) => {
  const directions = box(page, "Directions");
  await toEnd(page, directions);
  await page.keyboard.type(" Serve hot.");
  const last = async () => (await shownLines(directions)).at(-1);
  expect(await last()).toMatch(/until golden\. Serve hot\.$/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(last).toMatch(/until golden\.$/);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(last).toMatch(/Serve hot\.$/);
  // The keys too.
  await press(page, "Control+z");
  await expect.poll(last).toMatch(/until golden\.$/);
  await press(page, "Control+Shift+Z");
  await expect.poll(last).toMatch(/Serve hot\.$/);
  await page.getByRole("button", { name: "Start again" }).click();
  await expect.poll(last).toMatch(/until golden\.$/);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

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

test("a paste keeps one blank line where it had several, in one Undo step", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  await toEnd(page, ingredients);
  await press(page, "Enter");
  await press(page, "Enter");
  await paste(page, "\n\nFor the gravy:\n1 cup stock\n\n\n\n2 Tbsp flour");
  await expect
    .poll(async () => (await shownLines(ingredients)).slice(-6))
    .toEqual(["1 egg, beaten", "", "For the gravy:", "1 cup stock", "", "2 Tbsp flour"]);
  await page.getByRole("button", { name: "Undo" }).click();
  // Back to the two blank lines typed before it.
  await expect
    .poll(async () => (await shownLines(ingredients)).slice(-3))
    .toEqual(["1 egg, beaten", "", ""]);
});

test("a paste on one line leaves blank lines typed nearby alone", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  await toEnd(page, ingredients);
  await press(page, "Enter", 3);
  await page.keyboard.type("Chives");
  await ingredients.getByText("1 egg, beaten").click();
  await press(page, "End");
  await paste(page, " (large)");
  await expect
    .poll(async () => (await boxText(ingredients)).split("\n").slice(-4))
    .toEqual(["1 egg, beaten (large)", "", "", "Chives"]);
});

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
  // Still composing: the colon is there, the bold isn't yet; the Heading button already follows
  // the words, and the lines around it are drawn as always.
  const sauce = directions.locator(".cm-line", { hasText: "Sauce:" });
  await expect(sauce).toHaveCount(1);
  await page.waitForTimeout(150);
  await expect(sauce).not.toHaveClass(/cm-le-heading/);
  const heading = page.getByRole("button", { name: "Heading" }).nth(1);
  await expect(heading).toBeEnabled();
  await expect(heading).toHaveAttribute("aria-pressed", "true");
  await expect(directions.locator(".cm-le-q")).toHaveCount(1);
  await cdp.send("Input.insertText", { text: "Sauce:" });
  await expect(sauce).toHaveClass(/cm-le-heading/);
  await press(page, "Enter");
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
  // Nothing doubled or lost.
  expect((await shownLines(directions)).slice(-2)).toEqual([
    "Sauce:",
    "Simmer for 5 minutes the sauce.",
  ]);
  await expect(directions.locator(".cm-le-time", { hasText: "5 minutes" })).toHaveCount(1);
});

test("typing stays quick on a long recipe with a slow processor", async ({ page }, info) => {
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
  // From each key press to the next frame drawn after it.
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
    `Typing, CPU slowed 4x, 60 lines: p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`,
  );
  info.annotations.push({
    type: "typing",
    description: `p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`,
  });
  expect(delays.length).toBeGreaterThan(40);
  expect(p95).toBeLessThan(100);
});
