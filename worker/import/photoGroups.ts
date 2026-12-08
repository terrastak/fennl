import { detectImageType } from "../../shared/images";
import { PHOTO_GROUP_RULES } from "../../shared/photoGroups";
import type { AiPart } from "../ai/provider";

// The check on POST /api/import/photos/group (U55 part 2; shared/photoGroups.ts): small copies of
// photos dropped together, as base64, each a JPEG, PNG or WebP by its own bytes.

/** The largest request: the small copies travel as base64 text. */
export const GROUP_BODY_BYTES = Math.ceil((PHOTO_GROUP_RULES.bytes * 4) / 3) + 64 * 1024;

const fromBase64 = (text: string): Uint8Array | null => {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};

/** The photos as the AI reads them, labelled "Photo 1", "Photo 2"…; or why not. */
export function groupParts(
  body: { photos?: unknown } | null,
): { ok: true; parts: AiPart[] } | { ok: false; error: "invalid_request" | "photos_too_large" } {
  const photos = body?.photos;
  if (!Array.isArray(photos) || photos.length < 2 || photos.length > PHOTO_GROUP_RULES.photos) {
    return { ok: false, error: "invalid_request" };
  }
  const parts: AiPart[] = [];
  let total = 0;
  for (const [i, photo] of photos.entries()) {
    const image = (photo as { image?: unknown } | null)?.image;
    if (typeof image !== "string") return { ok: false, error: "invalid_request" };
    const bytes = fromBase64(image);
    const type = bytes ? detectImageType(bytes) : null;
    if (!bytes || (type !== "image/jpeg" && type !== "image/webp" && type !== "image/png")) {
      return { ok: false, error: "invalid_request" };
    }
    total += bytes.byteLength;
    if (total > PHOTO_GROUP_RULES.bytes) return { ok: false, error: "photos_too_large" };
    parts.push({ kind: "image", mediaType: type, bytes, label: `Photo ${i + 1}` });
  }
  return { ok: true, parts };
}
