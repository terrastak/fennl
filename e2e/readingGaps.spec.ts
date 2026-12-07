import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { DRAFT_SAVED, editorStatus } from "./recipes";
import { signInAdmin, useFreshAddress, useOwnAccount } from "./support";

// U28, owner's choice 7 of part 2: Done in the recipe editor sends what Fennl couldn't read (never
// while typing), and the admin console shows it under Records › What Fennl can't read, with Mark
// fixed. Locally at /admin (ACCESS_DEV_BYPASS stands in for Cloudflare Access).
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ context, isMobile }) => {
  test.skip(isMobile, "The admin console is checked on a computer");
  await useFreshAddress(context);
});

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

/** A word of letters only, so its own test's wording groups apart from every other run's. */
const letters = () =>
  [...Date.now().toString(36), ...Math.random().toString(36).slice(2, 6)]
    .map((c) => String.fromCharCode(97 + (parseInt(c, 36) % 26)))
    .join("");

test("Done sends what Fennl can't read, and the console lists it with Mark fixed", async ({
  page,
  context,
  browser,
  baseURL,
}, testInfo) => {
  const word = letters();
  const step = `Boil the ${word} hard for 1:30.`;

  // Someone writes a recipe with a step Fennl can't read, in a browser of their own.
  const person = await browser.newContext({
    baseURL: baseURL!,
    storageState: { cookies: [], origins: [] },
  });
  const cook = await person.newPage();
  await useOwnAccount(person, baseURL!);
  await cook.goto("/");
  await expect(cook.getByRole("heading", { level: 1, name: "All recipes" })).toBeVisible();
  const sent: string[] = [];
  cook.on("request", (req) => {
    if (req.method() === "POST" && req.url().endsWith("/api/reading-gaps")) {
      sent.push(req.postData() ?? "");
    }
  });
  await cook.getByRole("button", { name: "Add recipe" }).click();
  await cook.getByLabel("Title", { exact: true }).fill(`Boiled ${word}`);
  await cook.getByRole("textbox", { name: "Directions", exact: true }).click();
  await cook.keyboard.type(step);
  await expect(editorStatus(cook)).toHaveText(DRAFT_SAVED);
  // Nothing is sent while typing.
  expect(sent).toEqual([]);
  const told = cook.waitForRequest(
    (req) => req.method() === "POST" && req.url().endsWith("/api/reading-gaps"),
  );
  await cook.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(cook.getByRole("heading", { level: 1, name: `Boiled ${word}` })).toBeVisible();
  const body = (await told).postDataJSON() as {
    release: string;
    gaps: { wording: string; reason: string; list: string }[];
  };
  expect(body.gaps).toEqual([
    { wording: `${word} hard for 1:30.`, reason: "number-form", list: "directions" },
  ]);
  expect(Object.keys(body).sort()).toEqual(["gaps", "release"]);
  await person.close();

  // The admin console lists it under Records.
  await signInAdmin(page, context, testInfo, "reading-gaps");
  await page
    .getByRole("navigation", { name: "Admin sections" })
    .getByRole("button", { name: "What Fennl can’t read" })
    .click();
  const region = page.getByRole("region", { name: "What Fennl can’t read" });
  const row = region.getByRole("row").filter({ hasText: `${word} hard for 1:30.` });
  await expect(row).toContainText("Number written in an odd way");
  await expect(row).toContainText("Directions");
  await expectAccessible(page);

  await row.getByRole("button", { name: "Mark fixed" }).click();
  await expect(row).toContainText("Fixed");
  // The keyboard's place stays on the row's button as it moves, and the change is said.
  await expect(row.getByRole("button", { name: "Mark not fixed" })).toBeFocused();
  await expect(region.getByRole("status")).toHaveText(`Marked fixed: ${word} hard for 1:30.`);
  await row.getByRole("button", { name: "Mark not fixed" }).click();
  await expect(row.getByRole("button", { name: "Mark fixed" })).toBeFocused();

  // Kept in the admin log, without the words.
  await page
    .getByRole("navigation", { name: "Admin sections" })
    .getByRole("button", { name: "Activity" })
    .click();
  await expect(
    page.getByRole("cell", { name: "Marked a wording Fennl can’t read fixed" }).first(),
  ).toBeVisible();
  await expect(page.getByText(word)).toHaveCount(0);
});
