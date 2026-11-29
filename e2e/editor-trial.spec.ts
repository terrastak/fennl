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

const box = (page: Page, name: "Ingredients" | "Directions" | "Notes") =>
  page.getByRole("textbox", { name });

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
  // The one part Fennl can't read, a typo: underlined, with a "?" at the end of the line.
  await expect(directions.locator(".cm-le-unsure")).toHaveText(["1 to 11/2 hours"]);
  await expect(directions.locator(".cm-le-q")).toHaveCount(1);
  // The pie crust lines link to the Flaky Pie Crust recipe: a mark in the margin.
  await expect(marginOf(ingredients).locator(".cm-le-link-mark")).toHaveCount(1);
  await expect(marginOf(directions).locator(".cm-le-link-mark")).toHaveCount(1);
  // Times underlined; step numbers carry on after the blank line and the heading.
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
  const notes = box(page, "Notes");
  const texts = [await boxText(ingredients), await boxText(directions), await boxText(notes)];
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
    [ingredients, ingredients.locator(".cm-line", { hasText: "Flaky Pie Crust" }), "link"],
    [directions, directions.locator(".cm-line", { hasText: "Heat the oven" }), "words"],
    [directions, directions.locator(".cm-line").nth(4), "blank"],
    [directions, directions.locator(".cm-line", { hasText: /^Bake:$/u }), "heading"],
    [directions, directions.locator(".cm-line", { hasText: "Let it cool" }), "?"],
    [ingredients, ingredients.locator(".cm-line").nth(14), "blank"],
    [notes, notes.locator(".cm-line").first(), "words"],
    [notes, notes.locator(".cm-line").nth(1), "blank"],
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

test("a time is underlined once its last word is finished", async ({ page }) => {
  const directions = box(page, "Directions");
  await toEnd(page, directions);
  await page.keyboard.type(" Chill for 20 minu");
  await expect(directions.locator(".cm-le-time", { hasText: "20" })).toHaveCount(0);
  await page.keyboard.type("tes");
  await expect(directions.locator(".cm-le-time", { hasText: "20" })).toHaveCount(0);
  await page.keyboard.type(".");
  await expect(directions.locator(".cm-le-time", { hasText: "20" })).toHaveText("20 minutes");
});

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

test("times and what Fennl can't read have thin dashed underlines, in different colours", async ({
  page,
}) => {
  const directions = box(page, "Directions");
  const time = await marking(directions.locator(".cm-le-time").first());
  const unsure = await marking(directions.locator(".cm-le-unsure").first());
  // Times: dashed, no tint (owner's choice 2026-11-29).
  expect(time).toMatchObject({
    line: "underline",
    style: "dashed",
    background: "rgba(0, 0, 0, 0)",
  });
  expect(time.thickness).toBeLessThanOrEqual(1.5);
  // What Fennl can't read: the same thin dashes (2px before), in a softer warm red.
  expect(unsure).toMatchObject({ line: "underline", style: "dashed" });
  expect(unsure.thickness).toBeLessThanOrEqual(1.5);
  expect(unsure.colour).not.toBe(time.colour);
  expect(unsure.colour).toMatch(/^(rgba|color)\(/u);
});

/** A click on a computer, a tap on a phone, in the middle of `target`. */
async function tapOn(page: Page, target: Locator, phone: boolean) {
  const b = (await target.boundingBox())!;
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  if (phone) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

const COOL = "Let it cool";
const gapNote = (page: Page) => page.getByRole("dialog", { name: "What Fennl couldn't read" });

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
  await expect(note.getByRole("button", { name: "Change to “1 to 1½ hours”" })).toBeVisible();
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
  await expect(spoken).toHaveClass(/visually-hidden/);
  expect((await spoken.boundingBox())?.height ?? 0).toBeLessThanOrEqual(1);
  await expect(note).toHaveCount(0);
  await expect(q).toHaveCount(1);
  await expect(directions.locator(".cm-le-unsure")).toHaveCount(1);
  expectSameLayout(await layout(page), before, "cursor on the line");
  // Its "?" opens the note from there too; typing on the line closes it with the "?".
  await tapOn(page, q, phone);
  await expect(note).toContainText("Fennl can't read this time.");
  expectSameLayout(await layout(page), before, "note open from the line");
  // Typing on it: no underline, no "?", no note, nothing read out, until the line is left.
  await directions.getByText("Stir in the chicken").click();
  await press(page, "Home");
  await page.keyboard.type("Now ");
  await expect(note).toHaveCount(0);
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
  // The line now reads: no underline, no "?", and the time is a time.
  await expect(q).toHaveCount(0);
  await expect(directions.locator(".cm-le-unsure")).toHaveCount(0);
  await expect(line.locator(".cm-le-time")).toHaveText("1 to 1½ hours");
  expect(await boxText(directions)).toContain("for 1 to 1½ hours,");
  // One Undo puts it back, one Redo makes it again.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(line).toContainText("for 1 to 11/2 hours,");
  await expect(q).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await page.getByRole("button", { name: "Redo" }).click();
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
  await expect(directions.locator(".cm-le-q")).toHaveCount(0);
  // The cursor stayed where it was: what's typed next lands there, not after the change.
  await page.keyboard.type("@");
  const text = await boxText(directions);
  expect(text.indexOf("@")).toBeGreaterThan(text.indexOf("Stir in the chicken"));
  expect(text.indexOf("@")).toBeLessThan(text.indexOf("1 to 1½ hours"));
});

test("Alt+/ opens the note on the cursor's line, and the cursor stays", async ({ page }) => {
  const directions = box(page, "Directions");
  const note = gapNote(page);
  await directions.getByText(COOL).click();
  const before = await layout(page);
  await press(page, "Alt+/");
  await expect(note).toContainText("Fennl can't read this time.");
  await expect(directions).toBeFocused();
  expectSameLayout(await layout(page), before, "note open");
  await press(page, "Escape");
  await expect(note).toHaveCount(0);
  await expect(directions).toBeFocused();
  // Just after typing on the line, while its "?" is out of sight, too.
  await page.keyboard.type("s");
  await press(page, "Backspace");
  await expect(directions.locator(".cm-le-q")).toHaveCount(0);
  await press(page, "Alt+/");
  await expect(note).toContainText("Fennl can't read this time.");
  await press(page, "Escape");
  // On a line with nothing to explain, the key opens nothing.
  await directions.getByText("Heat the oven").click();
  await press(page, "Alt+/");
  await expect(note).toHaveCount(0);
  expect(await boxText(directions)).not.toContain("÷");
});

test("the note opens above its ? when the screen has no room below", async ({ page }) => {
  const directions = box(page, "Directions");
  const q = directions.locator(".cm-le-q");
  const size = page.viewportSize()!;
  const at = (await q.boundingBox())!;
  // The "?" near the bottom of a short screen.
  await page.setViewportSize({ width: size.width, height: Math.ceil(at.y + at.height + 40) });
  const before = await layout(page);
  await q.dispatchEvent("click");
  const note = gapNote(page);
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
  const directions = box(page, "Directions");
  const q = (await directions.locator(".cm-le-q").boundingBox())!;
  await page.mouse.click(q.x + q.width / 2, q.y - 4);
  await expect(gapNote(page)).toHaveCount(0);
  await expect(directions).toBeFocused();
});

test("typing on the ?'s line keeps its place, so nothing wraps or moves", async ({ page }) => {
  const directions = box(page, "Directions");
  // Every line with words is a whole number of lines tall (a long one wraps), "?" or not.
  const heights = await directions
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines.filter((l) => l.textContent).map((l) => l.getBoundingClientRect().height),
    );
  const one = Math.min(...heights);
  for (const h of heights) {
    expect(Math.abs(h / one - Math.round(h / one)), JSON.stringify(heights)).toBeLessThan(0.02);
  }
  // Where it is on the page, so scrolling to the cursor doesn't count as moving.
  const rect = (el: Element) => {
    const r = el.getBoundingClientRect();
    return [r.x + scrollX, r.y + scrollY, r.width, r.height];
  };
  const q = await directions.locator(".cm-le-q").evaluate(rect);
  const before = await layout(page);
  await directions.getByText("Stir in the chicken").click();
  await press(page, "Home");
  // A letter typed and taken back: the line's words are as they were, still being typed on.
  await page.keyboard.type("s");
  await press(page, "Backspace");
  await expect(directions.locator(".cm-le-q")).toHaveCount(0);
  const held = await directions.locator(".cm-le-q-held").evaluate(rect);
  held.forEach((v, i) => expect(Math.abs(v - q[i]!)).toBeLessThanOrEqual(0.5));
  expectSameLayout(await layout(page), before, "typing");
  await press(page, "Control+Home");
  await expect(directions.locator(".cm-le-q")).toHaveCount(1);
  expectSameLayout(await layout(page), before, "left");
});

test("a tap on another ? opens its note, even with one open", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const directions = box(page, "Directions");
  // A second typo, on a new last line.
  await toEnd(page, directions);
  await press(page, "Enter");
  await page.keyboard.type("Let it rest for 2 to 21/2 hours before serving.");
  await leave(page);
  const qs = directions.locator(".cm-le-q");
  await expect(qs).toHaveCount(2);
  await qs.first().scrollIntoViewIfNeeded();
  await tapOn(page, qs.first(), phone);
  const note = gapNote(page);
  await expect(note.getByRole("button", { name: "Change to “1 to 1½ hours”" })).toBeVisible();
  await expect(qs.first()).toHaveAttribute("aria-expanded", "true");
  // ✕ is a finger's width to tap.
  const close = note.getByRole("button", { name: "Close" });
  const area = await close.evaluate((el) => {
    const after = getComputedStyle(el, "::after");
    const grow = -parseFloat(after.top || "0");
    return el.getBoundingClientRect().width + 2 * Math.max(0, grow);
  });
  expect(area).toBeGreaterThanOrEqual(44);
  await qs.nth(1).scrollIntoViewIfNeeded();
  await tapOn(page, qs.nth(1), phone);
  await expect(note.getByRole("button", { name: "Change to “2 to 2½ hours”" })).toBeVisible();
});

const linkMenu = (page: Page) => page.getByRole("dialog", { name: "Linked recipe" });
const finder = (page: Page) => page.getByRole("dialog", { name: "Link a recipe" });
const crustMark = (page: Page) =>
  marginOf(box(page, "Ingredients")).locator(".cm-le-link-mark").first();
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

test("a line's link mark opens what it links to, and nothing moves", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const before = await layout(page);
  await crustMark(page).scrollIntoViewIfNeeded();
  await tapOn(page, crustMark(page), phone);
  // The recipe it links to, as the recipe list's card: its cover, title, who added it, stars and
  // time, categories and heart.
  await expect(linkMenu(page)).toContainText("Links to");
  const card = linkedCard(page);
  await expect(card).toContainText("Flaky Pie Crust");
  await expect(card).toContainText("Brian");
  await expect(card).toContainText("5 stars");
  await expect(card).toContainText("1 hr 15 min");
  await expect(card).toContainText("Baking › Pastry");
  await expect(card).toContainText("Favorite");
  const cover = card.locator("img");
  await expect(cover).toBeVisible();
  expect(await cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(linkMenu(page).getByRole("button", { name: "Open" })).toBeVisible();
  expectSameLayout(await layout(page), before, "menu open");
  await expectOnScreen(page, linkMenu(page));
  await expectAccessible(page);
  // Open: on this page, a note saying where it would go, which moves nothing.
  await linkMenu(page).getByRole("button", { name: "Open" }).click();
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Open goes to" })).toHaveText(
    "In the recipe editor, Open goes to Flaky Pie Crust.",
  );
  expectSameLayout(await layout(page), before, "opened");
  // ✕, Escape and a tap elsewhere close it.
  await tapOn(page, crustMark(page), phone);
  await linkMenu(page).getByRole("button", { name: "Close" }).click();
  await expect(linkMenu(page)).toHaveCount(0);
  await tapOn(page, crustMark(page), phone);
  await expect(linkMenu(page)).toBeVisible();
  // Opened by a tap, the menu itself takes the focus (no button looks chosen), and gives it back
  // to the box as it closes, never to nowhere.
  await expect(linkMenu(page)).toBeFocused();
  // Tab reaches Open first (✕ comes last, though it shows at the top).
  await page.keyboard.press("Tab");
  await expect(linkMenu(page).getByRole("button", { name: "Open" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(page.locator('[data-list="ingredients"]')).toBeFocused();
  await tapOn(page, crustMark(page), phone);
  await leave(page);
  await expect(linkMenu(page)).toHaveCount(0);
  expectSameLayout(await layout(page), before, "menu closed");
  // A finger's 44px to tap; with a mouse, where it's seen.
  const area = await crustMark(page).evaluate((el) => {
    const after = getComputedStyle(el, "::after");
    return {
      height: el.getBoundingClientRect().height - 2 * parseFloat(after.top || "0"),
      width:
        el.getBoundingClientRect().width -
        parseFloat(after.left || "0") -
        parseFloat(after.right || "0"),
    };
  });
  if (phone) {
    expect(area.height).toBeGreaterThanOrEqual(44);
    expect(area.width).toBeGreaterThanOrEqual(44);
  } else expect(area.height).toBeLessThan(30);
});

test("Unlink takes the link away, and Undo brings it back", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const marks = marginOf(box(page, "Ingredients")).locator(".cm-le-link-mark");
  await crustMark(page).scrollIntoViewIfNeeded();
  await tapOn(page, crustMark(page), phone);
  await linkMenu(page).getByRole("button", { name: "Unlink" }).click();
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(marks).toHaveCount(0);
  // Its words stay.
  expect(await boxText(box(page, "Ingredients"))).toContain("1 batch Flaky Pie Crust");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks).toHaveCount(1);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(marks).toHaveCount(0);
});

test("Change… finds another recipe, ranked by the line, never one making a loop", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const before = await layout(page);
  await crustMark(page).scrollIntoViewIfNeeded();
  await tapOn(page, crustMark(page), phone);
  await linkMenu(page).getByRole("button", { name: "Change…" }).click();
  const find = finder(page);
  await expect(find).toContainText("Find a recipe to link to “1 batch Flaky Pie Crust”");
  const search = find.getByRole("searchbox");
  await expect(search).toBeFocused();
  // Nothing typed: the recipes whose titles match the line, best first, each a small card read
  // out with who added it, stars, time and categories.
  const offered = find.getByRole("list", { name: "Recipes to link" }).getByRole("button");
  await expect(offered).toHaveCount(3);
  expect(await matchNames(find)).toEqual([
    "Flaky Pie Crust, Brian, 5 stars, 1 hr 15 min, Baking › Pastry, Favorite",
    "Flaky Pie Crust, Sarah, 4 stars, 40 min, Pies › Savory, Make ahead",
    "Pie Crust (all-butter), Sarah, 3 stars, 1 hr 30 min, Baking › Pastry",
  ]);
  expectSameLayout(await layout(page), before, "finder open");
  await expectAccessible(page);
  // The Gravy uses this recipe, so linking it would go round in a circle.
  await search.fill("gravy");
  await expect(find).toContainText("Gravy already uses this recipe, so it can’t be linked here.");
  await search.fill("pancakes");
  await expect(find).toContainText("No recipe by that name.");
  await search.fill("butter");
  await expect(offered).toHaveCount(2);
  expect(await matchNames(find)).toEqual([
    "Pie Crust (all-butter), Sarah, 3 stars, 1 hr 30 min, Baking › Pastry",
    "Herb Butter, Brian, 10 min, Sauces & butters",
  ]);
  await offered.first().click();
  await expect(find).toHaveCount(0);
  await tapOn(page, crustMark(page), phone);
  // A recipe with no cover shows its first letter, as in the recipe list.
  await expect(linkedCard(page)).toContainText("Pie Crust (all-butter)");
  await expect(linkedCard(page).locator("span[aria-hidden='true']").first()).toHaveText("P");
  await expect(linkedCard(page).locator("img")).toHaveCount(0);
  await page.keyboard.press("Escape");
  expectSameLayout(await layout(page), before, "changed");
  // One Undo step.
  await page.getByRole("button", { name: "Undo" }).click();
  await tapOn(page, crustMark(page), phone);
  await expect(linkedCard(page)).toContainText("Flaky Pie Crust");
  await expect(linkedCard(page)).toContainText("Brian");
});

test("two recipes of the same name are told apart, and the other one can be chosen", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const before = await layout(page);
  await crustMark(page).scrollIntoViewIfNeeded();
  await tapOn(page, crustMark(page), phone);
  await linkMenu(page).getByRole("button", { name: "Change…" }).click();
  const find = finder(page);
  await find.getByRole("searchbox").fill("crust");
  const offered = find.getByRole("list", { name: "Recipes to link" }).getByRole("button");
  await expect(offered).toHaveCount(3);
  // Each card says who added it, its stars and time and its categories, under the same name.
  const brians = offered.nth(0);
  const sarahs = offered.nth(1);
  await expect(brians).toContainText("Flaky Pie Crust");
  await expect(brians).toContainText("Brian");
  await expect(brians).toContainText("Baking › Pastry");
  await expect(brians).toHaveAttribute("aria-current", "true");
  await expect(sarahs).toContainText("Flaky Pie Crust");
  await expect(sarahs).toContainText("Sarah");
  await expect(sarahs).toContainText("40 min");
  await expect(sarahs).toContainText("Pies › Savory, Make ahead");
  await expect(sarahs).not.toHaveAttribute("aria-current", "true");
  await expect(brians).toHaveAccessibleName(
    "Flaky Pie Crust, Brian, 5 stars, 1 hr 15 min, Baking › Pastry, Favorite",
  );
  await expect(sarahs).toHaveAccessibleName(
    "Flaky Pie Crust, Sarah, 4 stars, 40 min, Pies › Savory, Make ahead",
  );
  // Their covers are pictures; one with none shows its first letter.
  await expect(brians.locator("img")).toBeVisible();
  await expect(sarahs.locator("img")).toBeVisible();
  await expect(offered.nth(2).locator("img")).toHaveCount(0);
  expectSameLayout(await layout(page), before, "finder open");
  await expectOnScreen(page, find);
  // A finger's 44px for each.
  for (const match of await offered.all()) {
    expect((await match.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await expectAccessible(page);
  await sarahs.click();
  await expect(find).toHaveCount(0);
  await tapOn(page, crustMark(page), phone);
  const card = linkedCard(page);
  await expect(card).toContainText("Flaky Pie Crust");
  await expect(card).toContainText("Sarah");
  await expect(card).toContainText("Pies › Savory");
  await expect(card).not.toContainText("Brian");
  await expect(card.locator("img")).toBeVisible();
  expectSameLayout(await layout(page), before, "menu open on the other one");
  await expectOnScreen(page, linkMenu(page));
  // Undo links Brian's again, in one step.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo" }).click();
  await tapOn(page, crustMark(page), phone);
  await expect(linkedCard(page)).toContainText("Brian");
});

/** Where the page's sticky bar ends, in the window. */
const barBottom = (page: Page) =>
  page.getByRole("button", { name: "Start again" }).evaluate((el) => {
    let at: Element | null = el;
    while (at && getComputedStyle(at).position !== "sticky") at = at.parentElement;
    return at ? at.getBoundingClientRect().bottom : 0;
  });

/** Whether a floating menu or finder is whole on the screen, below the page's sticky bar. */
async function expectWhollyShown(page: Page, menu: Locator) {
  const at = (await menu.boundingBox())!;
  expect(at.y).toBeGreaterThanOrEqual(await barBottom(page));
  expect(at.y + at.height).toBeLessThanOrEqual(page.viewportSize()!.height);
}

test("a step's link menu opens under the whole step, and its finder stays on the screen", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const directions = box(page, "Directions");
  const mark = marginOf(directions).locator(".cm-le-link-mark").first();
  const step = directions.locator(".cm-line", { hasText: "Roll out the Flaky Pie Crust" });
  await mark.scrollIntoViewIfNeeded();
  // Where the page settles once scrolled (the margin is drawn again), before the tap.
  await expect(async () => {
    const was = (await mark.boundingBox())!.y;
    await page.waitForTimeout(100);
    expect((await mark.boundingBox())!.y).toBe(was);
  }).toPass();
  const before = await layout(page);
  await tapOn(page, mark, phone);
  // Never over the step it belongs to: under all of it (or above all of it).
  const line = (await step.boundingBox())!;
  const menu = (await linkMenu(page).boundingBox())!;
  expect(menu.y >= line.y + line.height - 1 || menu.y + menu.height <= line.y + 1).toBe(true);
  await expectWhollyShown(page, linkMenu(page));
  await linkMenu(page).getByRole("button", { name: "Change…" }).click();
  const find = finder(page);
  await expect(find.getByRole("searchbox")).toBeFocused();
  // The step is quoted in two lines at most.
  const label = find.locator("label");
  const lines = await label.evaluate(
    (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
  );
  expect(lines).toBeLessThanOrEqual(2.1);
  await expectWhollyShown(page, find);
  // Many matches: still whole on the screen, the matches scrolling.
  await find.getByRole("searchbox").fill("e");
  await expect(find.getByRole("list", { name: "Recipes to link" }).getByRole("button")).toHaveCount(
    6,
  );
  await expectWhollyShown(page, find);
  expectSameLayout(await layout(page), before, "finder open");
});

test("on a short screen (a phone's keyboard up), the finder's search box and matches show", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 480 });
  await crustMark(page).scrollIntoViewIfNeeded();
  await tapOn(page, crustMark(page), phone);
  await linkMenu(page).getByRole("button", { name: "Change…" }).click();
  const find = finder(page);
  await find.getByRole("searchbox").fill("crust");
  const matches = find.getByRole("list", { name: "Recipes to link" });
  await expect(matches.getByRole("button")).toHaveCount(3);
  // Whole, out from under the page's bar, its matches scrolling.
  await expectWhollyShown(page, find);
  expect(await matches.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true);
  await expect(find.getByRole("searchbox")).toBeInViewport({ ratio: 1 });
  await expect(matches.getByRole("button").first()).toBeInViewport();
});

test("Link a recipe links the cursor's line, and is off on headings and blank lines", async ({
  page,
}, info) => {
  const phone = info.project.name === "phone";
  const ingredients = box(page, "Ingredients");
  const button = page.getByRole("button", { name: "Link a recipe" }).first();
  const marks = marginOf(ingredients).locator(".cm-le-link-mark");
  await pressOn(page, ingredients.locator(".cm-line", { hasText: "For the top:" }), phone);
  await expect(button).toBeDisabled();
  await pressOn(page, ingredients.locator(".cm-line").nth(9), phone);
  await expect(button).toBeDisabled();
  await pressOn(page, ingredients.locator(".cm-line", { hasText: "2 cups chicken stock" }), phone);
  await expect(button).toBeEnabled();
  const before = await layout(page);
  await button.click();
  const find = finder(page);
  await expect(find.getByRole("searchbox")).toBeFocused();
  await expect(find.getByRole("list", { name: "Recipes to link" }).getByRole("button")).toHaveCount(
    2,
  );
  expect(await matchNames(find)).toEqual([
    "Chicken Stock, Sarah, 4 stars, 4 hr, Soups › Stocks, Make ahead",
    "Roast Chicken, Sarah, 5 stars, 1 hr 35 min, Dinners › Chicken, Sunday roasts",
  ]);
  expectSameLayout(await layout(page), before, "finder open");
  await find.getByRole("button", { name: "Chicken Stock" }).click();
  await expect(find).toHaveCount(0);
  await expect(marks).toHaveCount(2);
  // Back in the words, on the line: the button now opens its menu.
  await expect(ingredients).toBeFocused();
  await button.click();
  await expect(linkedCard(page)).toContainText("Chicken Stock");
  // From the keyboard, its first button takes the focus: Open.
  await expect(linkMenu(page).getByRole("button", { name: "Open" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(ingredients).toBeFocused();
  // A heading never links to a recipe: made one, the line's link goes in the same Undo step.
  await page.getByRole("button", { name: "Heading" }).first().click();
  await expect(marks).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks).toHaveCount(2);
  // Escape from the finder too, and Undo takes the link away.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks).toHaveCount(1);
});

test("two linked lines in a row: each mark opens its own menu", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  const ingredients = box(page, "Ingredients");
  await pressOn(page, ingredients.locator(".cm-line", { hasText: "1 egg, beaten" }), phone);
  await page.getByRole("button", { name: "Link a recipe" }).first().click();
  await finder(page).getByRole("searchbox").fill("herb");
  await finder(page).getByRole("button", { name: "Herb Butter" }).click();
  const marks = marginOf(ingredients).locator(".cm-le-link-mark");
  await expect(marks).toHaveCount(2);
  // The bottom edge of the upper mark is still the upper mark, on a phone too.
  const upper = (await marks.first().boundingBox())!;
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x!, y!)?.closest("button")?.getAttribute("aria-label"),
    [upper.x + upper.width / 2, upper.y + upper.height - 1],
  );
  expect(hit).toBe("Linked to Flaky Pie Crust");
});

test("the Notes box: the same box, as plain text", async ({ page }) => {
  const notes = box(page, "Notes");
  const margin = notes.locator("xpath=..").locator(".cm-gutters");
  // No step numbers, no headings, no "?", no times marked ("3 months", "overnight").
  await expect(margin).toHaveCount(0);
  await expect(notes.locator(".cm-le-heading, .cm-le-q, .cm-le-time, .cm-le-unsure")).toHaveCount(
    0,
  );
  const one = await oneLine(page);
  await expectEvenLines(notes, one, "notes");
  // Typing a colon or a time never formats it, and nothing moves.
  await toEnd(page, notes);
  await press(page, "Enter");
  await page.keyboard.type("Variations:");
  const before = await layout(page);
  await press(page, "Enter");
  await page.keyboard.type("Bake for 1 to 11/2 hours");
  await press(page, "ArrowUp");
  await leave(page);
  await expect(notes.locator(".cm-le-heading, .cm-le-q, .cm-le-time, .cm-le-unsure")).toHaveCount(
    0,
  );
  const after = await layout(page);
  after.boxes[2]!.tops.slice(0, 4).forEach((top, n) => {
    expect(Math.abs(top - before.boxes[2]!.tops[n]!), `line ${n + 1}`).toBeLessThanOrEqual(0.5);
  });
  // A paste keeps its blank lines, as plain text does.
  await toEnd(page, notes);
  await paste(page, "\n\n\nServe with a green salad.");
  await expect.poll(() => boxText(notes)).toMatch(/hours\n\n\nServe with a green salad\.$/u);
  // Undo and Redo through the page's own steps.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => boxText(notes)).toMatch(/1 to 11\/2 hours$/u);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(() => boxText(notes)).toMatch(/green salad\.$/u);
  await press(page, "Control+z");
  await expect.poll(() => boxText(notes)).toMatch(/1 to 11\/2 hours$/u);
  await expectAccessible(page);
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
