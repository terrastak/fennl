import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { addRecipe, premium, syncStatus } from "./recipes";
import { useOwnAccount } from "./support";

// One place to import (U55 part 1, owner's choices 2026-12-08): files dragged over any page dim the
// window with "Drop to import"; dropped, Import opens with a row for each; in the recipe editor,
// photos dropped anywhere go on that recipe. ⌘V on the Import page imports what was copied.

/** Drags files from outside the window over the page and drops them, as a person would. */
async function dropFiles(page: Page, files: { name: string; type: string; base64: string }[]) {
  await page.evaluate(async (list) => {
    const data = new DataTransfer();
    for (const f of list) {
      const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
      data.items.add(new File([bytes], f.name, { type: f.type }));
    }
    const target = document.querySelector("main") ?? document.body;
    target.dispatchEvent(new DragEvent("dragenter", { dataTransfer: data, bubbles: true }));
    target.dispatchEvent(
      new DragEvent("dragover", { dataTransfer: data, bubbles: true, cancelable: true }),
    );
    (window as unknown as { held: DataTransfer }).held = data;
  }, files);
}

async function release(page: Page) {
  await page.evaluate(() => {
    const data = (window as unknown as { held: DataTransfer }).held;
    const target = document.querySelector("main") ?? document.body;
    target.dispatchEvent(
      new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }),
    );
  });
}

const photo = (name: string) => ({
  name,
  type: "image/png",
  base64: readFileSync("test_images/FN1.png").toString("base64"),
});

test("drop anywhere, rows for what was dropped, ⌘V on Import, photos dropped in the editor", async ({
  page,
  context,
  baseURL,
}, info) => {
  test.skip(info.project.name === "phone", "Dragging files is a computer's.");
  test.setTimeout(90_000);
  await useOwnAccount(context, baseURL!);
  await premium(context, baseURL!);
  await page.goto("/");
  await expect(syncStatus(page)).toHaveText("Saved to cloud");

  // Over the recipe list: the window says what will happen, and nothing on the page moves.
  await dropFiles(page, [
    photo("card.png"),
    { name: "menu.pages", type: "", base64: Buffer.from("PK\x03\x04zz").toString("base64") },
  ]);
  const overlay = page.locator("[data-drop-anywhere]");
  await expect(overlay).toContainText("Drop to import");
  await expect(overlay).toContainText("2 files");
  await release(page);
  await expect(overlay).toHaveCount(0);

  // Import opens, a row for each: the photo ready to read, the Pages file explained.
  await expect(page).toHaveURL(/\/import$/);
  const pages = page.getByRole("region", { name: "Can't read: menu.pages" });
  await expect(pages).toContainText("File › Export To › Word");
  await expect(
    page.getByRole("region", { name: "From photos or screenshots: card.png" }),
  ).toContainText("1 page, read in this order");
  // Fennl offers to keep the file to learn its kind: Send it, saying which app made it.
  await expect(pages).toContainText("Only Fennl’s team will look at it");
  await pages.getByLabel("Which app made it?").fill("Pages");
  await pages.getByRole("button", { name: "Send it" }).click();
  await expect(pages).toContainText("Sent. Thank you");

  // ⌘V with copied words, outside any box: a row reads them.
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/plain", "https://example.com/recipes/soup");
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  });
  // Without Fennl's button in this browser, the link's row says what reads links (U55 part 4).
  const link = page.getByRole("region", { name: "From a link" });
  await expect(link).toContainText("Fennl reads links with its extension in your browser.");
  await expect(link.getByRole("link", { name: "Open the page" })).toHaveAttribute(
    "href",
    "https://example.com/recipes/soup",
  );
  // A Google Doc's link is a Google Doc's row, told how to bring it without the button.
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData(
      "text/plain",
      "https://docs.google.com/document/d/1AbcdefghijklmnopqrstuvwxyZ/edit",
    );
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  });
  await expect(page.getByRole("region", { name: /From Google Docs/ })).toContainText(
    "File › Download › Microsoft Word (.docx)",
  );
  await expect(page.getByRole("heading", { name: "What Fennl can read" })).toBeVisible();
  // No extension in this browser: the set-up card at the top shows its steps (U60), the first
  // open; Not now shrinks it to one line, and Set up brings it back.
  const setup = page.getByRole("region", { name: "Import any recipe website in one click" });
  await expect(setup.locator("[data-step]")).toHaveText([
    /^1Add Fennl to Chrome/,
    /^2Pin it next to the address bar \(optional\)/,
    /^3Connect to your account/,
  ]);
  await expect(setup.locator("[data-step='add']")).toContainText(
    "Fennl’s extension isn’t in the Chrome Web Store yet.",
  );
  await expect(page.getByRole("region", { name: "Fennl’s extension" })).toHaveCount(0);
  await setup.getByRole("button", { name: "Not now" }).click();
  await expect(setup).toHaveCount(0);
  await page.getByRole("button", { name: "Set up" }).click();
  await expect(setup).toBeVisible();
  // Set up here before (done) and now removed: the notice says so, and Add it again starts the
  // card over (owner's report 2026-12-13: nothing showed once the button was removed).
  await page.evaluate(() => localStorage.setItem("fennl:extension-setup", "done"));
  await page.reload();
  const notice = page.getByRole("region", { name: "Fennl’s extension" });
  await expect(notice).toContainText("Fennl’s extension is disabled or was removed from Chrome");
  // Not now leaves a chip by the title, and the title stays where it was.
  const title = page.getByRole("heading", { level: 1, name: "Import" });
  const titleTop = (await title.boundingBox())!.y;
  await notice.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("button", { name: "Fennl’s extension is disabled" }).click();
  expect((await title.boundingBox())!.y).toBe(titleTop);
  // The card opens in place, with no reload.
  await page.evaluate(() => ((window as unknown as { samePage: boolean }).samePage = true));
  await notice.getByRole("button", { name: "Help me fix it" }).click();
  await notice.getByRole("button", { name: "Add it again" }).click();
  await expect(setup.locator("[data-step='add']")).toHaveAttribute("data-state", "open");
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { samePage?: boolean }).samePage)).toBe(
    true,
  );
  // Removed: the page the browser opens then notes it, and the notice says so (U60).
  await page.goto("/extension-removed");
  await expect(page.getByRole("heading", { name: "Fennl’s extension was removed" })).toBeVisible();
  await page.evaluate(() => localStorage.setItem("fennl:extension-setup", "done"));
  await page.getByRole("link", { name: "Go to Import" }).click();
  await expect(notice).toContainText("Fennl’s extension was removed from Chrome");
  await notice.getByRole("button", { name: "Add it again" }).click();
  await expect(setup.locator("[data-step='add']")).toHaveAttribute("data-state", "open");

  // In the editor, photos dropped anywhere go on that recipe, not to Import.
  await page.goto("/");
  await addRecipe(page, "Pho");
  await page.getByRole("link", { name: /Pho/ }).click();
  await page.getByRole("link", { name: "Edit recipe" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit recipe" })).toBeVisible();
  await dropFiles(page, [photo("bowl.png")]);
  await expect(overlay).toContainText("Drop to add to this recipe");
  await release(page);
  await expect(page.getByRole("region", { name: "Photos" }).getByText("1 of 10")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page).toHaveURL(/\/edit$/);
});
