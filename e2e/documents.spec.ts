import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { premium, syncStatus } from "./recipes";
import { showFolded, useOwnAccount } from "./support";

// Phase E18: a recipe saved as a document. The file is read on the device; its text goes the
// way pasted text does (Fennl's own rules when clearly laid out, free; the AI otherwise, here the
// local test server's stand-in), and on Premium a Word file's photos are offered to keep.

const LAID_OUT = `Grandma's Banana Bread

Serves 8

Ingredients
3 ripe bananas
1/2 cup butter, melted
2 cups flour

Directions
Mash the bananas and stir in the butter.
Fold in the flour and bake at 350°F for 60 minutes.`;

test("Premium: a Word file is read, shown beside the draft, and its photo offered to keep", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  // Chosen on the Import page (U55): its row says what was found, with Review.
  await page
    .locator("[data-import-choose]")
    .setInputFiles("test-docs/Cranberry Oatmeal Chocolate Christmas Cookies.docx");
  const section = page.getByRole("region", { name: "From a file" });
  await section.getByRole("link", { name: "Review" }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/import\/[0-9a-f-]{36}$/);

  const source = page.getByRole("region", { name: "The document" });
  await showFolded(
    source.getByRole("button", { name: "Show the document" }),
    source.getByLabel("The text of Cranberry Oatmeal Chocolate Christmas Cookies.docx"),
  );
  await expect(
    source.getByLabel("The text of Cranberry Oatmeal Chocolate Christmas Cookies.docx"),
  ).toContainText("1 stick + 6T butter, softened");
  // The Quaker Oats lid in the document, offered as a photo to keep.
  const photos = page.getByRole("region", { name: "Photos" });
  await expect(photos.getByRole("img")).toHaveCount(1);
  await expect(photos.getByLabel("Keep photo 1")).toBeChecked();

  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test("Free: a clearly laid out text file is read for free; files Fennl can't read are explained", async ({
  page,
  context,
  baseURL,
}) => {
  await useOwnAccount(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  // Each file its own row (U55): the one Fennl can't read says how to save it as one it can.
  await page.locator("[data-import-choose]").setInputFiles([
    { name: "Banana bread.md", mimeType: "text/markdown", buffer: Buffer.from(LAID_OUT) },
    { name: "Old recipe.doc", mimeType: "application/msword", buffer: Buffer.from("x") },
  ]);
  await expect(page.getByRole("region", { name: "Can't read: Old recipe.doc" })).toContainText(
    "This is an older Word file.",
  );
  await expect(page.getByRole("region", { name: "From a file: Banana bread.md" })).toContainText(
    "Found Grandma's Banana Bread",
  );
  const waiting = page.getByRole("region", { name: "Waiting for review" });
  await waiting.getByRole("link", { name: "Grandma's Banana Bread" }).click();
  await expect(page.getByRole("region", { name: "The document" })).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Grandma's Banana Bread");
});
