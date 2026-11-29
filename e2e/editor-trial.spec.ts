import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

// U28: the editor test page (/editor-trial), the Ingredients and Directions boxes on CodeMirror.
// No sign-in; nothing is saved. Runs as a computer and as a phone (an Android phone's keyboard
// sends Enter and Backspace differently, and the "?" note sits above the keyboard).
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

/**
 * The box's text as the page's session holds it, every blank line included (folded ones are only
 * hidden on the screen).
 */
const boxText = (editor: Locator) =>
  editor.evaluate((el) => {
    const text = el.closest("[data-text]")?.getAttribute("data-text");
    if (text == null) throw new Error("No text on the box's section");
    return text;
  });

/** Where every line of both boxes is on the screen, and how tall each box is. */
const layout = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".cm-editor")].map((editor) => ({
      height: editor.getBoundingClientRect().height,
      tops: [...editor.querySelectorAll(".cm-line")].map((l) => l.getBoundingClientRect().top),
    })),
  );

/** The same layout, to half a pixel (rounding). */
function expectSameLayout(after: Awaited<ReturnType<typeof layout>>, before: typeof after) {
  expect(after.length).toBe(before.length);
  after.forEach((editor, i) => {
    const was = before[i]!;
    expect(Math.abs(editor.height - was.height), "box height").toBeLessThanOrEqual(0.5);
    expect(editor.tops.length, "lines shown").toBe(was.tops.length);
    editor.tops.forEach((top, n) => {
      expect(Math.abs(top - was.tops[n]!), `line ${n + 1} of box ${i + 1}`).toBeLessThanOrEqual(
        0.5,
      );
    });
  });
}

/** A click on a computer, a tap on a phone, a little way into the line's words. */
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
  // Times tinted; step numbers carry on after the gap and the heading.
  await expect(directions.locator(".cm-le-time")).toHaveText([
    "8 minutes",
    "1 minute",
    "18 minutes",
    "25 to 30 minutes",
  ]);
  await expect(numbers(directions)).toHaveText(["1", "2", "3", "4", "5", "6"]);
  // Each run of blank lines without the cursor is a half-line gap.
  await expect(ingredients.locator(".cm-le-gap")).toHaveCount(2);
  await expectAccessible(page);
});

test("a heading turns bold as its colon is typed, its space comes once the line is left", async ({
  page,
}) => {
  const ingredients = box(page, "Ingredients");
  await toEnd(page, ingredients);
  await press(page, "Enter");
  await page.keyboard.type("Garnish:");
  const garnish = ingredients.locator(".cm-line", { hasText: "Garnish:" });
  await expect(garnish).toHaveClass(/cm-le-heading/);
  // The line typed on never moves.
  await expect(garnish).not.toHaveClass(/cm-le-spaced/);
  await press(page, "Enter");
  await page.keyboard.type("Parsley");
  await expect(garnish).toHaveClass(/cm-le-spaced/);

  // The Heading button (and Ctrl+B) makes a line plain for good, and a heading again.
  await press(page, "ArrowUp");
  await expect(page.getByRole("button", { name: "Heading" }).first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Heading" }).first().click();
  await expect(garnish).not.toHaveClass(/cm-le-heading/);
  await expect(page.getByRole("button", { name: "Heading" }).first()).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await press(page, "Control+b");
  await expect(garnish).toHaveClass(/cm-le-heading/);
  // Its words never change.
  expect((await shownLines(ingredients)).slice(-2)).toEqual(["Garnish:", "Parsley"]);
});

test("Alt+↑ and Alt+↓ move the line the cursor is on", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  await toEnd(page, ingredients);
  // Each move is read out, a second one the same way too.
  await page.evaluate(() => {
    const said: string[] = [];
    (window as unknown as { said: string[] }).said = said;
    const live = [...document.querySelectorAll("[aria-live]")].find((el) =>
      el.classList.contains("visually-hidden"),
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

test("clicking or tapping on words moves nothing in either box, nor does tabbing in", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const ingredients = box(page, "Ingredients");
  const directions = box(page, "Directions");
  const texts = [await boxText(ingredients), await boxText(directions)];
  // Lines with words and no "?", so no note comes under the box.
  const onion = ingredients.locator(".cm-line", { hasText: "1 medium onion" });
  const peas = ingredients.locator(".cm-line", { hasText: "1 cup frozen peas" });
  const oven = directions.locator(".cm-line", { hasText: "Heat the oven" });
  const roll = directions.locator(".cm-line", { hasText: "Roll out the Flaky" });

  // Tabbing in from the button before the box.
  let before = await layout(page);
  await page.getByRole("button", { name: "Start again" }).focus();
  await page.keyboard.press("Tab");
  await expect(ingredients).toBeFocused();
  await page.waitForTimeout(200);
  expectSameLayout(await layout(page), before);
  await page.getByRole("heading", { level: 1 }).click();
  await expect(ingredients).not.toBeFocused();

  // Into each box from outside it, then from line to line inside it, then into the other box.
  for (const [line, editor] of [
    [onion, ingredients],
    [peas, ingredients],
    [oven, directions],
    [roll, directions],
    [peas, ingredients],
  ] as const) {
    await line.scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
    before = await layout(page);
    await pressOn(page, line, phone);
    await expect(editor).toBeFocused();
    await expect.poll(() => cursorOn(line)).toBe(true);
    await page.waitForTimeout(200);
    expectSameLayout(await layout(page), before);
  }
  // Nothing was deleted.
  expect([await boxText(ingredients), await boxText(directions)]).toEqual(texts);
});

test("a gap opens while the cursor is on it, and folds once the cursor leaves", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const ingredients = box(page, "Ingredients");
  const text = await boxText(ingredients);
  // The blank line after the mustard: a half-line gap.
  const gap = ingredients.locator(".cm-line").nth(9);
  const peas = ingredients.locator(".cm-line", { hasText: "1 cup frozen peas" });
  await expect(gap).toHaveClass(/cm-le-gap/);
  const one = (await ingredients.locator(".cm-line", { hasText: "1 medium onion" }).boundingBox())!
    .height;
  expect((await gap.boundingBox())!.height).toBeLessThan(one * 0.75);
  // The gap in the middle of the screen, so the page can scroll to keep a line where it was.
  await gap.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - innerHeight / 2));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(one);

  // Onto the gap: it opens to a full line, with the cursor on it, and stays where it was.
  const gapTop = (await gap.boundingBox())!.y;
  await pressOn(page, gap, phone);
  await expect(gap).not.toHaveClass(/cm-le-gap/);
  await expect.poll(() => cursorOn(gap)).toBe(true);
  expect(Math.abs((await gap.boundingBox())!.height - one)).toBeLessThanOrEqual(1);
  expect(Math.abs((await gap.boundingBox())!.y - gapTop)).toBeLessThanOrEqual(0.5);
  // The other gap stays folded.
  await expect(ingredients.locator(".cm-le-gap")).toHaveCount(1);
  expect(await boxText(ingredients)).toBe(text);

  // Onto a line with words below it: the gap folds, and the line pressed stays where it was.
  const peasTop = (await peas.boundingBox())!.y;
  await pressOn(page, peas, phone);
  await expect(gap).toHaveClass(/cm-le-gap/);
  await expect.poll(() => cursorOn(peas)).toBe(true);
  expect(Math.abs((await peas.boundingBox())!.y - peasTop)).toBeLessThanOrEqual(0.5);
  expect(await boxText(ingredients)).toBe(text);

  // Open again, then out of the box: every run folds.
  await pressOn(page, gap, phone);
  await expect(gap).not.toHaveClass(/cm-le-gap/);
  await page.getByRole("heading", { level: 1 }).click();
  await expect(ingredients.locator(".cm-le-gap")).toHaveCount(2);
  expect(await boxText(ingredients)).toBe(text);
});

test("Enter opens a run of blank lines, and arrow keys fold it and reach it again", async ({
  page,
}) => {
  const ingredients = box(page, "Ingredients");
  const peas = ingredients.locator(".cm-line", { hasText: "1 cup frozen peas" });
  const one = (await peas.boundingBox())!.height;
  await peas.click();
  await press(page, "End");
  await press(page, "Enter", 2);
  // Two blank lines, both full height, the cursor on the second.
  const blank1 = ingredients.locator(".cm-line").nth(12);
  const blank2 = ingredients.locator(".cm-line").nth(13);
  await expect
    .poll(async () => (await shownLines(ingredients)).slice(11, 15))
    .toEqual(["1 cup frozen peas", "", "", "1 tsp fresh thyme leaves"]);
  for (const line of [blank1, blank2]) {
    await expect(line).not.toHaveClass(/cm-le-gap/);
    expect(Math.abs((await line.boundingBox())!.height - one)).toBeLessThanOrEqual(1);
  }
  expect(await cursorOn(blank2)).toBe(true);
  expect(await boxText(ingredients)).toContain("1 cup frozen peas\n\n\n1 tsp fresh thyme");

  // Down onto the words: one half-line gap where the two were, nothing deleted.
  await press(page, "ArrowDown");
  await expect
    .poll(async () => (await shownLines(ingredients)).slice(11, 14))
    .toEqual(["1 cup frozen peas", "", "1 tsp fresh thyme leaves"]);
  await expect(blank1).toHaveClass(/cm-le-gap/);
  expect(await boxText(ingredients)).toContain("1 cup frozen peas\n\n\n1 tsp fresh thyme");

  // Back up: the arrow reaches the gap, and it opens again.
  await press(page, "ArrowUp");
  await expect
    .poll(async () => (await shownLines(ingredients)).slice(11, 15))
    .toEqual(["1 cup frozen peas", "", "", "1 tsp fresh thyme leaves"]);
  await expect(ingredients.locator(".cm-line").nth(12)).not.toHaveClass(/cm-le-gap/);

  // Down from the mustard onto the other gap: it opens, and the run left folds.
  await ingredients.getByText("Dijon mustard").click();
  await press(page, "End");
  await press(page, "ArrowDown");
  const mustardGap = ingredients.locator(".cm-line").nth(9);
  await expect(mustardGap).not.toHaveClass(/cm-le-gap/);
  expect(await cursorOn(mustardGap)).toBe(true);
  await expect(ingredients.locator(".cm-line").nth(12)).toHaveClass(/cm-le-gap/);

  // Typing elsewhere, then leaving the box: everything folds; every blank line is kept.
  await press(page, "ArrowDown");
  await press(page, "Home");
  await page.keyboard.type("Hot ");
  await expect(mustardGap).toHaveClass(/cm-le-gap/);
  await page.getByRole("heading", { level: 1 }).click();
  await expect(ingredients.locator(".cm-le-gap")).toHaveCount(3);
  expect(await boxText(ingredients)).toContain(
    "1 spoonful Dijon mustard\n\nHot 3 cups shredded cooked chicken\n1 cup frozen peas\n\n\n1 tsp",
  );
});

test("Enter at a line's start shows the blank lines it leaves, and ↑ lands just above", async ({
  page,
}) => {
  const ingredients = box(page, "Ingredients");
  const carrots = ingredients.locator(".cm-line", { hasText: "2 carrots" });
  const one = (await carrots.boundingBox())!.height;
  await carrots.click();
  await press(page, "Home");
  await press(page, "Enter", 3);
  // Three full-height blank lines above the line, the cursor still on it.
  await expect
    .poll(async () => (await shownLines(ingredients)).slice(2, 7))
    .toEqual(["1 medium onion, diced", "", "", "", "2 carrots, peeled and sliced"]);
  for (const n of [3, 4, 5]) {
    const line = ingredients.locator(".cm-line").nth(n);
    await expect(line).not.toHaveClass(/cm-le-gap/);
    expect(Math.abs((await line.boundingBox())!.height - one)).toBeLessThanOrEqual(1);
  }
  expect(await cursorOn(carrots)).toBe(true);
  // Up: onto the blank line just above.
  await press(page, "ArrowUp");
  expect(await cursorOn(ingredients.locator(".cm-line").nth(5))).toBe(true);

  // Out of the box: one gap. Back on the line, ↑ opens the run onto its last line.
  await page.getByRole("heading", { level: 1 }).click();
  await expect(ingredients.locator(".cm-line").nth(3)).toHaveClass(/cm-le-gap/);
  await carrots.click();
  await press(page, "Home");
  await press(page, "ArrowUp");
  await expect(ingredients.locator(".cm-line").nth(3)).not.toHaveClass(/cm-le-gap/);
  await expect.poll(() => cursorOn(ingredients.locator(".cm-line").nth(5))).toBe(true);
  expect(await boxText(ingredients)).toContain("diced\n\n\n\n2 carrots");
});

test("typing on a new line in a run of blank lines moves nothing above it", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  // Two new blank lines after the peas; the second typed on.
  await ingredients.getByText("1 cup frozen peas").click();
  await press(page, "End");
  await press(page, "Enter", 2);
  const typed = ingredients.locator(".cm-line").nth(13);
  await expect(typed).not.toHaveClass(/cm-le-gap/);
  const top = (await typed.boundingBox())!.y;
  await page.keyboard.type("Corn");
  await expect(typed).toHaveText("Corn");
  await expect(ingredients.locator(".cm-line").nth(12)).not.toHaveClass(/cm-le-gap/);
  expect(Math.abs((await typed.boundingBox())!.y - top)).toBeLessThanOrEqual(0.5);
  // Off the line: the blank line above folds.
  await press(page, "ArrowDown");
  await expect(ingredients.locator(".cm-line").nth(12)).toHaveClass(/cm-le-gap/);

  // Enter at the end of the line above a gap, then a new line typed: the lines below stay put.
  await ingredients.getByText("Dijon mustard").click();
  await press(page, "End");
  await press(page, "Enter");
  const chicken = ingredients.locator(".cm-line", { hasText: "3 cups shredded" });
  const chickenTop = (await chicken.boundingBox())!.y;
  await page.keyboard.type("Salt");
  await expect(ingredients.locator(".cm-line").nth(9)).toHaveText("Salt");
  expect(Math.abs((await chicken.boundingBox())!.y - chickenTop)).toBeLessThanOrEqual(0.5);
  expect(await boxText(ingredients)).toContain("mustard\nSalt\n\n3 cups shredded");
});

test("Backspace under a folded run takes the whole gap", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  await ingredients.getByText("1 cup frozen peas").click();
  await press(page, "End");
  await press(page, "Enter", 3);
  await press(page, "ArrowDown");
  await press(page, "Home");
  await expect(ingredients.locator(".cm-line").nth(12)).toHaveClass(/cm-le-gap/);
  await press(page, "Backspace");
  expect(await boxText(ingredients)).toContain("1 cup frozen peas\n1 tsp fresh thyme");
  await expect
    .poll(async () => (await shownLines(ingredients)).slice(11, 13))
    .toEqual(["1 cup frozen peas", "1 tsp fresh thyme leaves"]);
});

test("a double-click after leaving an open run picks the word pressed", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "a mouse's double-click");
  const ingredients = box(page, "Ingredients");
  await ingredients.getByText("Dijon mustard").click();
  await press(page, "End");
  await press(page, "Enter", 2);
  await expect(ingredients.locator(".cm-line").nth(9)).not.toHaveClass(/cm-le-gap/);
  await page.waitForTimeout(600);
  // At the top of the page, so the fold can't be made up for by scrolling.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const word = await ingredients
    .locator(".cm-line", { hasText: "1 cup frozen peas" })
    .evaluate((line) => {
      const text = [...line.childNodes].find((n) => n.textContent?.includes("frozen"))!;
      const range = document.createRange();
      const at = text.textContent!.indexOf("frozen");
      range.setStart(text, at);
      range.setEnd(text, at + "frozen".length);
      const r = range.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
  await page.mouse.dblclick(word.x, word.y);
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("frozen");
  // Then the run folds.
  await expect(ingredients.locator(".cm-line").nth(9)).toHaveClass(/cm-le-gap/);
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("frozen");
});

test("a gap opened with a key doesn't scroll the page, even after a press with no lifting", async ({
  page,
}) => {
  const ingredients = box(page, "Ingredients");
  const gap = ingredients.locator(".cm-line").nth(9);
  await ingredients.getByText("Dijon mustard").click();
  await press(page, "End");
  await page.evaluate(() => window.scrollTo(0, 120));
  const scrolled = await page.evaluate(() => window.scrollY);
  // A right-button press whose lifting never comes (a menu took it), then a main-button one.
  for (const button of [2, 0]) {
    await page.evaluate((b) => {
      document.body.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, button: b, isPrimary: true }),
      );
    }, button);
    await press(page, "ArrowDown");
    await expect(gap).not.toHaveClass(/cm-le-gap/);
    expect(await cursorOn(gap)).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    await press(page, "ArrowUp");
    await expect(gap).toHaveClass(/cm-le-gap/);
  }
});

test("on the ?'s line its place is kept, so the line wraps the same", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  const rect = (el: Element) => {
    const r = el.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height];
  };
  const q = await ingredients.locator(".cm-le-q").nth(1).evaluate(rect);
  await ingredients.getByText("Dijon mustard").click();
  await expect(ingredients.locator(".cm-le-q")).toHaveCount(1);
  const held = await ingredients.locator(".cm-le-q-held").evaluate(rect);
  held.forEach((v, i) => expect(Math.abs(v - q[i]!)).toBeLessThanOrEqual(0.5));
});

test("coming into the box never moves the line tapped, and a drag picks the words it crossed", async ({
  page,
}, info) => {
  const ingredients = box(page, "Ingredients");
  // A run of blank lines above the line to tap.
  await ingredients.getByText("1 tsp fresh thyme leaves").click();
  await press(page, "Home");
  await press(page, "Enter", 3);
  await page.getByRole("heading", { level: 1 }).click();
  await expect(ingredients.locator(".cm-le-gap")).toHaveCount(3);
  const line = ingredients.locator(".cm-line", { hasText: "1 egg, beaten" });
  const before = (await line.boundingBox())!;
  const at = { x: before.x + 20, y: before.y + before.height / 2 };
  if (info.project.name === "phone") await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  // In the box: the gaps stay as they were, and the line is where it was.
  await expect(ingredients).toBeFocused();
  await page.waitForTimeout(200);
  await expect(ingredients.locator(".cm-le-gap")).toHaveCount(3);
  const after = (await line.boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(0.5);
  if (info.project.name === "phone") return;

  // A drag that starts outside the box selects the words it crossed on the screen.
  await page.getByRole("heading", { level: 1 }).click();
  await expect(ingredients.locator(".cm-le-gap")).toHaveCount(3);
  const from = (await ingredients
    .locator(".cm-line", { hasText: "3 cups shredded" })
    .boundingBox())!;
  const to = (await line.boundingBox())!;
  await page.mouse.move(from.x + 1, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 30, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  const selected = await page.evaluate(() => getSelection()?.toString() ?? "");
  expect(selected).toMatch(/^3 cups shredded/u);
  expect(selected).toMatch(/\n1 eg$/u);
});

test("step numbers carry on after a gap, and an empty step shows its next number", async ({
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

test("the ? opens a note, and the line's note shows when back on it", async ({ page }) => {
  const ingredients = box(page, "Ingredients");
  await ingredients.locator(".cm-le-q").first().click();
  const note = page.getByRole("dialog");
  await expect(note).toContainText("Fennl can't tell what “2” and “1” measure.");
  await expect(note).toContainText("Written as “2 Tbsp for the pan, 1 Tbsp for the crust”");
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(note).toHaveCount(0);
  await ingredients.locator(".cm-le-q").nth(1).click();
  await expect(note).toContainText("Fennl doesn't know how much a spoonful is.");
  await note.getByRole("button", { name: "Close" }).click();
  await expect(note).toHaveCount(0);

  // Back on the line: the underline stays, its "?" goes, and the note is under the box.
  await ingredients.getByText("Dijon mustard").click();
  const lineNote = page.getByTestId("ingredients-line-note");
  await expect(lineNote).toContainText("Fennl doesn't know how much a spoonful is.");
  await expect(lineNote).toHaveAttribute("aria-live", "polite");
  await expect(ingredients.locator(".cm-le-q")).toHaveCount(1);
  await expect(ingredients.locator(".cm-le-unsure", { hasText: "1 spoonful" })).toHaveCount(1);
  // Typing on it: nothing until the line is left.
  await press(page, "End");
  await page.keyboard.type(" (or more)");
  await expect(ingredients.locator(".cm-le-unsure", { hasText: "1 spoonful" })).toHaveCount(0);
  await expect(lineNote).toBeEmpty();
  await press(page, "ArrowDown");
  await expect(ingredients.locator(".cm-le-unsure", { hasText: "1 spoonful" })).toHaveCount(1);
});

test("the ? never changes its line's height, so nothing below moves", async ({ page }) => {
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
  // Onto the "?" line and off it again (its "?" goes and comes back).
  await ingredients.getByText("1½ cups milk").click();
  const below = ingredients.locator(".cm-line", { hasText: "3 cups shredded" });
  const y = (await below.boundingBox())!.y;
  await press(page, "ArrowDown");
  await expect(ingredients.locator(".cm-le-q")).toHaveCount(1);
  expect((await below.boundingBox())!.y).toBeCloseTo(y, 0);
  await press(page, "ArrowUp");
  await expect(ingredients.locator(".cm-le-q")).toHaveCount(2);
  expect((await below.boundingBox())!.y).toBeCloseTo(y, 0);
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
