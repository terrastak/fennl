// The photo viewer's sums (U42): how big a photo is when it fits, how far it may zoom, and where
// it sits as it's zoomed and dragged; and the name a saved photo gets. Pure, so they're tested
// without a browser.

export interface Size {
  width: number;
  height: number;
}

/** Zoomed by `scale` (1 is fitted) and moved by x and y from the middle of the stage. */
export interface View {
  scale: number;
  x: number;
  y: number;
}

export const FITTED: View = { scale: 1, x: 0, y: 0 };

/** The steps of + and −, times the fitted size. */
const STEPS = [1, 1.5, 2, 3, 4, 6, 8];

/**
 * The photo's size when it fits the stage whole: as large as the stage allows, but never larger
 * than the photo itself, so a small photo isn't blown up blurred.
 */
export function fitted(photo: Size, stage: Size): Size {
  if (photo.width <= 0 || photo.height <= 0 || stage.width <= 0 || stage.height <= 0)
    return { width: 0, height: 0 };
  const ratio = Math.min(stage.width / photo.width, stage.height / photo.height, 1);
  return { width: photo.width * ratio, height: photo.height * ratio };
}

/**
 * How far it may zoom, times the fitted size: at least 4×, and up to twice the photo's own pixels
 * (a cookbook page photographed large can be read up close), never past 8×.
 */
export function maxScale(photo: Size, fit: Size): number {
  if (fit.width <= 0) return 1;
  return Math.min(8, Math.max(4, (2 * photo.width) / fit.width));
}

/** Kept inside the stage: a side larger than the stage can't leave a gap; a smaller one stays centred. */
export function clamp(view: View, fit: Size, stage: Size): View {
  const width = fit.width * view.scale;
  const height = fit.height * view.scale;
  const roomX = Math.max(0, (width - stage.width) / 2);
  const roomY = Math.max(0, (height - stage.height) / 2);
  return {
    scale: view.scale,
    x: Math.min(roomX, Math.max(-roomX, view.x)),
    y: Math.min(roomY, Math.max(-roomY, view.y)),
  };
}

/**
 * Zoomed to `scale` keeping the point at (px, py) (measured from the stage's middle) where it
 * is on the screen, as a wheel, a double-click or a pinch expects.
 */
export function zoomAt(
  view: View,
  scale: number,
  px: number,
  py: number,
  fit: Size,
  stage: Size,
  max: number,
): View {
  const next = Math.min(max, Math.max(1, scale));
  if (next === 1) return FITTED;
  const ratio = next / view.scale;
  return clamp(
    { scale: next, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio },
    fit,
    stage,
  );
}

/** The next step in or out from `scale`, for + and −. */
export function step(scale: number, direction: 1 | -1, max: number): number {
  const steps = [...STEPS.filter((s) => s < max), max];
  if (direction > 0) return steps.find((s) => s > scale + 0.01) ?? max;
  return [...steps].reverse().find((s) => s < scale - 0.01) ?? 1;
}

/** "Fit", or how large it is against the fitted size ("200%"). */
export function zoomWords(scale: number): string {
  return scale <= 1.001 ? "Fit" : `${Math.round(scale * 100)}%`;
}

/** "Lemon Cake 2.webp": the recipe's name, the photo's place when it has others, its kind. */
export function fileName(title: string, index: number, count: number, type: string): string {
  const kinds: Record<string, string> = {
    "image/webp": "webp",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/avif": "avif",
  };
  const base =
    title
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "Photo";
  return `${base}${count > 1 ? ` ${index + 1}` : ""}.${kinds[type] ?? "jpg"}`;
}
