import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { gunzipSync, gzipSync, strFromU8, strToU8, unzipSync, zipSync } from "fflate";

// U44: a Paprika file of one recipe whose cover is Paprika's small copy, and the same picture four
// times as big, as the recipe's site would have it.

const SAMPLE = "import-quality/test_paprika/owner-library-sample.paprikarecipes";
const FAJITAS = "Chicken Fajitas With Avocado Crema.paprikarecipe";
export const FAJITAS_TITLE = "Chicken Fajitas With Avocado Crema";

/** One recipe from the sample, its photo's web address the one given. */
export function oneRecipe(photoUrl: string): { file: Buffer; photo: string } {
  const entries = unzipSync(new Uint8Array(readFileSync(SAMPLE)));
  const recipe = JSON.parse(strFromU8(gunzipSync(entries[FAJITAS]!))) as Record<string, unknown>;
  recipe.image_url = photoUrl;
  const file = zipSync({ [FAJITAS]: gzipSync(strToU8(JSON.stringify(recipe))) }, { level: 0 });
  return { file: Buffer.from(file), photo: String(recipe.photo_data) };
}

/** The same picture four times as big, as the recipe's site would have it. */
export async function bigger(page: Page, photo: string): Promise<Buffer> {
  const base64 = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const small = await createImageBitmap(new Blob([bytes]));
    const canvas = new OffscreenCanvas(small.width * 4, small.height * 4);
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(small, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
    const out = new Uint8Array(await blob.arrayBuffer());
    let text = "";
    for (const byte of out) text += String.fromCharCode(byte);
    return btoa(text);
  }, photo);
  return Buffer.from(base64, "base64");
}
