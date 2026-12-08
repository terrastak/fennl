import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { gunzipSync, gzipSync, strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { premium, recipeCard, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// Phase E13: a Paprika 3 library, read on the device and imported after a preview. Importing
// again updates what changed in Paprika, keeping the version from before, which the recipe page
// offers to compare and put back (owner's choices 2026-10-21).

const SAMPLE = "import-quality/test_paprika/owner-library-sample.paprikarecipes";
const LATKES = "Crispy Potato Latkes.paprikarecipe";

/** The sample with the latkes changed in Paprika: an ingredient, and so its hash. */
function changedSample(): Buffer {
  const entries = unzipSync(new Uint8Array(readFileSync(SAMPLE)));
  const recipe = JSON.parse(strFromU8(gunzipSync(entries[LATKES]!))) as Record<string, unknown>;
  recipe.ingredients = String(recipe.ingredients).replace(
    "1/2 cup grated onion",
    "1 cup grated onion",
  );
  recipe.hash = "CHANGED-IN-PAPRIKA";
  entries[LATKES] = gzipSync(strToU8(JSON.stringify(recipe)));
  return Buffer.from(zipSync(entries, { level: 0 }));
}

test("Premium: a library is previewed, imported with photos, and updated with the earlier version kept", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(180_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  const section = page.getByRole("region", { name: "From Paprika" }).first(); // the newest row (U55)
  await page.locator("[data-import-choose]").setInputFiles(SAMPLE);

  await expect(section.getByRole("heading", { name: /: 8 recipes$/ })).toBeVisible();
  await expect(section).toContainText("8 new recipes to import.");
  await expect(section).toContainText("8 photos (about");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  await section.getByRole("button", { name: "Import 8 recipes" }).click();
  await expect(section.getByRole("status").last()).toContainText("Imported 8 new recipes.", {
    timeout: 120_000,
  });
  await expect(section).toContainText("Added 8 photos.");

  // Paprika's notes are the recipe's own (U35), labelled with where it came from; never signed
  // with the importing person's name, since the file doesn't say who wrote them.
  await page.goto("/");
  await page
    .getByRole("link", { name: /Chicken Fajitas/ })
    .first()
    .click();
  const notes = page.getByRole("region", { name: "Notes" }).getByRole("listitem");
  await expect(notes).toHaveCount(1);
  await expect(notes.first()).toContainText("Allowed to blacken a little");
  await expect(notes.first()).toContainText("From Tasteofhome.com");
  await expect(page.getByRole("button", { name: /Edit your note/ })).toHaveCount(0);
  await page.goto("/import");

  // The same file again: nothing new.
  await page.locator("[data-import-choose]").setInputFiles(SAMPLE);
  await expect(section).toContainText("8 recipes already in Fennl, unchanged.");
  await expect(section).toContainText("Everything in this file is already in Fennl.");
  await section.getByRole("button", { name: "Cancel" }).click();

  // Changed in Paprika: updated, the version from before kept.
  await page.locator("[data-import-choose]").setInputFiles({
    name: "My Recipes.paprikarecipes",
    mimeType: "application/zip",
    buffer: changedSample(),
  });
  const changed = section.getByRole("group", {
    name: "1 recipe changed in Paprika since you imported it",
  });
  await expect(changed.getByLabel(/^Update it/)).toBeChecked();
  await section.getByRole("button", { name: "Import" }).click();
  await expect(section.getByRole("status").last()).toContainText("Updated 1 recipe from Paprika", {
    timeout: 60_000,
  });

  await page.goto("/");
  await recipeCard(page, "Crispy Potato Latkes").getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Crispy Potato Latkes" })).toBeVisible();
  await expect(page.getByText("1 cup grated onion")).toBeVisible();
  const notice = page.getByRole("region", { name: "Updated from Paprika" });
  await notice.getByRole("button", { name: "Compare" }).click();
  await expect(notice.getByRole("definition").filter({ hasText: "Before" })).toContainText(
    "1/2 cup grated onion",
  );
  await notice.getByRole("button", { name: "Put the earlier version back" }).click();
  await expect(notice).toBeHidden();
  await expect(page.getByText("1/2 cup grated onion")).toBeVisible();
});

test("Free: the text comes in, photos stay in Paprika, and a file that isn't one is explained", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await useOwnAccount(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  const section = page.getByRole("region", { name: "From Paprika" }).first(); // the newest row (U55)
  await page.locator("[data-import-choose]").setInputFiles({
    name: "Recipes.paprikarecipes",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("Just some text, renamed."),
  });
  await expect(section.getByRole("alert")).toContainText("This isn't a Paprika export.");

  await page.locator("[data-import-choose]").setInputFiles(SAMPLE);
  await expect(section).toContainText("Photos stay in Paprika");
  await section.getByRole("button", { name: "Import 8 recipes" }).click();
  await expect(section.getByRole("status").last()).toContainText("Imported 8 new recipes.", {
    timeout: 60_000,
  });
  await page.goto("/");
  await expect(recipeCard(page, "Cornmeal-Fried Onion Rings")).toBeVisible();
});

test("U32: Premium given while the app is open shows at the next file chosen, with no reload", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await useOwnAccount(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  const section = page.getByRole("region", { name: "From Paprika" }).first(); // the newest row (U55)
  await page.locator("[data-import-choose]").setInputFiles(SAMPLE);
  await expect(section).toContainText("Photos stay in Paprika");
  await section.getByRole("button", { name: "Cancel" }).click();

  // Premium given elsewhere (the admin console, or another window): the server alone knows.
  await premium(context, baseURL!);
  await page.locator("[data-import-choose]").setInputFiles(SAMPLE);
  await expect(section).toContainText("8 photos (about");
  await expect(section).not.toContainText("Photos stay in Paprika");
});

/** The sample's 8 recipes and covers, made into `count` different recipes (U30). */
function biggerSample(count: number): Buffer {
  const entries = Object.entries(unzipSync(new Uint8Array(readFileSync(SAMPLE))));
  const out: Record<string, Uint8Array> = {};
  for (let i = 0; i < count; i++) {
    const [name, bytes] = entries[i % entries.length]!;
    const recipe = JSON.parse(strFromU8(gunzipSync(bytes))) as Record<string, unknown>;
    const photo = Buffer.from(String(recipe.photo_data), "base64");
    photo[photo.length - 3] = i % 251;
    out[`${i}-${name}`] = gzipSync(
      strToU8(
        JSON.stringify({
          ...recipe,
          uid: `BIG-${i}`,
          hash: `BIG-HASH-${i}`,
          name: i === 0 ? "Trash Me Tacos" : `${String(recipe.name)} ${i + 1}`,
          photo_data: photo.toString("base64"),
          photo_hash: `BIG-PHOTO-${i}`,
        }),
      ),
    );
  }
  return Buffer.from(zipSync(out, { level: 0 }));
}

test("U30: the import goes on across pages with its progress at the bottom; Cancel, then choosing the file again, never duplicates", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(240_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/import");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  const file = {
    name: "Library.paprikarecipes",
    mimeType: "application/zip",
    // More recipes than the photos in flight when Cancel is pressed (8 requests of 25 at once,
    // GROUPS_AT_ONCE and PHOTO_GROUP in app/import/paprikaImport.ts), so some are left unreached.
    buffer: biggerSample(210),
  };
  // Photos held up until Cancel is pressed, so there's time to look around and cancel.
  let release: () => void = () => undefined;
  const cancelled = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/images/upload-many*", async (route) => {
    await cancelled;
    await route.continue();
  });
  const section = page.getByRole("region", { name: "From Paprika" }).first(); // the newest row (U55)
  await page.locator("[data-import-choose]").setInputFiles(file);
  await section.getByRole("button", { name: "Import 210 recipes" }).click();

  // The bar at the bottom of the window, on every page.
  const bar = page.locator("[data-held-notices]");
  await expect(bar).toContainText("Importing from Paprika");
  await expect(bar.getByRole("progressbar", { name: "Importing from Paprika" })).toBeVisible();
  await page.getByRole("link", { name: "All recipes" }).first().click();
  // Counted once they reach the account (U32).
  await expect(bar).toContainText("210 of 210 recipes", { timeout: 30_000 });
  await expect(bar).toContainText(/of 210 photos/);
  const box = await bar.boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.y + box!.height).toBeGreaterThan(viewport.height - 120);

  // Cancel: it stops after the step under way; what came in stays.
  await bar.getByRole("button", { name: "Cancel" }).click();
  release();
  await expect(bar).toContainText("You cancelled the import.", { timeout: 60_000 });
  await bar.getByRole("button", { name: "Close" }).click();
  await expect(bar).toHaveCount(0);
  await page.unroute("**/api/images/upload-many*");

  // One recipe to Trash meanwhile.
  await page.getByRole("searchbox", { name: "Search recipes" }).fill("Trash Me Tacos");
  await page
    .getByRole("link", { name: /Trash Me Tacos/ })
    .first()
    .click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // The same file again: nothing new to add, the Trash one asked about, the photos not reached
  // still to come.
  await page.goto("/import");
  await page.locator("[data-import-choose]").setInputFiles(file);
  await expect(section).toContainText("209 recipes already in Fennl, unchanged.");
  const trash = section.getByRole("group", {
    name: /1 recipe from an earlier import is in your Trash/,
  });
  await trash.getByRole("button", { name: "Bring all back" }).click();
  await expect(trash.getByRole("combobox")).toHaveValue("restore");
  await section.getByRole("button", { name: "Import", exact: true }).click();
  await expect(bar).toContainText("Brought back 1 recipe from Trash.", { timeout: 120_000 });
  await expect(syncStatus(page)).toHaveText("Saved to cloud");
  // See your recipes (U33): just what this import changed, and the finished bar goes.
  await bar.getByRole("link", { name: "See your recipes" }).click();
  await expect(page).toHaveURL(/[?&]import=/);
  await expect(bar).toHaveCount(0);
  // The one brought back and those given the photos the cancelled run didn't reach; not all 210.
  await expect(page.getByRole("heading", { level: 2, name: /^\d+ recipes?$/ })).not.toHaveText(
    "210 recipes",
  );
  await page.getByRole("searchbox", { name: "Search recipes" }).fill("Trash Me Tacos");
  await expect(page).toHaveURL(/[?&]import=/);
  await expect(page.getByRole("link", { name: /Trash Me Tacos/ }).first()).toBeVisible();

  // Every recipe once, with its photo.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "210 recipes" })).toBeAttached();
  await page.goto("/import");
  await page.locator("[data-import-choose]").setInputFiles(file);
  await expect(section).toContainText("210 recipes already in Fennl, unchanged.");
  await expect(section).toContainText("Everything in this file is already in Fennl.");
});
