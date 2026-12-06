// Whether two photos are the same picture (U44): Paprika's small cover copy and the photo the
// recipe's site showed, before Fennl puts the second in the first's place. Both are drawn tiny (a
// GRID × GRID grid of colours, which a resize, a recompression or a little sharpening barely
// changes) and compared colour by colour. Paprika's copy may be trimmed to another shape than the
// original, so the web photo is also tried trimmed to the copy's shape: from the middle, and from
// either end. Fennl only replaces when it's sure (owner's choice 2026-12-05).

/** The grid's side, in cells. */
export const GRID = 24;

/** How alike the two must be (1 is identical), checked on the owner's own library. */
export const SAME_PICTURE = 0.9;

/** Shapes this close are taken as the same shape. */
const SAME_SHAPE = 0.04;

export interface Size {
  width: number;
  height: number;
}

/** A part of a photo, in its own pixels. */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The parts of the web photo to compare with the cover: all of it when the two have the same
 * shape; otherwise trimmed to the cover's shape, from the middle and from either end.
 */
export function cropsFor(cover: Size, photo: Size): Crop[] {
  const whole = { x: 0, y: 0, width: photo.width, height: photo.height };
  const coverShape = cover.width / cover.height;
  const photoShape = photo.width / photo.height;
  if (Math.abs(coverShape / photoShape - 1) <= SAME_SHAPE) return [whole];
  if (photoShape > coverShape) {
    // The photo is wider: trimmed at the sides.
    const width = Math.round(photo.height * coverShape);
    const spare = photo.width - width;
    return [Math.round(spare / 2), 0, spare].map((x) => ({ x, y: 0, width, height: photo.height }));
  }
  const height = Math.round(photo.width / coverShape);
  const spare = photo.height - height;
  return [Math.round(spare / 2), 0, spare].map((y) => ({ x: 0, y, width: photo.width, height }));
}

/** A grid's red, green and blue cells, from RGBA pixels GRID × GRID. */
export function gridFrom(rgba: ArrayLike<number>): Float32Array {
  const cells = GRID * GRID;
  const grid = new Float32Array(cells * 3);
  for (let i = 0; i < cells; i++) {
    grid[i] = rgba[i * 4] as number;
    grid[cells + i] = rgba[i * 4 + 1] as number;
    grid[cells * 2 + i] = rgba[i * 4 + 2] as number;
  }
  return grid;
}

/**
 * How alike two grids are: for each colour, how closely the light and dark parts line up
 * (correlation, 1 is the same picture, 0 unrelated), averaged. A colour that's flat in both (a
 * plain background) counts by how close the two are instead.
 */
export function likeness(a: Float32Array, b: Float32Array): number {
  const cells = GRID * GRID;
  let total = 0;
  for (let channel = 0; channel < 3; channel++) {
    const from = channel * cells;
    let meanA = 0;
    let meanB = 0;
    for (let i = 0; i < cells; i++) {
      meanA += a[from + i] as number;
      meanB += b[from + i] as number;
    }
    meanA /= cells;
    meanB /= cells;
    let both = 0;
    let onlyA = 0;
    let onlyB = 0;
    for (let i = 0; i < cells; i++) {
      const da = (a[from + i] as number) - meanA;
      const db = (b[from + i] as number) - meanB;
      both += da * db;
      onlyA += da * da;
      onlyB += db * db;
    }
    // Barely any change across the picture (under 2 levels on average): compare the levels.
    const flat = 4 * cells;
    if (onlyA < flat && onlyB < flat) {
      total += 1 - Math.min(1, Math.abs(meanA - meanB) / 32);
    } else if (onlyA < flat || onlyB < flat) {
      total += 0;
    } else {
      total += both / Math.sqrt(onlyA * onlyB);
    }
  }
  return total / 3;
}

/** The best likeness over the crops tried. */
export function bestLikeness(cover: Float32Array, tries: Float32Array[]): number {
  return tries.reduce((best, grid) => Math.max(best, likeness(cover, grid)), -1);
}

// ---------------------------------------------------------------------------------------------
// In the browser
// ---------------------------------------------------------------------------------------------

type Canvas = OffscreenCanvas | HTMLCanvasElement;

function canvas(width: number, height: number): Canvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return element;
}

/** The part of the picture drawn GRID × GRID, through a middle size so every pixel counts. */
function drawGrid(picture: ImageBitmap, crop: Crop): Float32Array {
  const step = canvas(GRID * 8, GRID * 8);
  const stepContext = step.getContext("2d") as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
  stepContext.imageSmoothingQuality = "high";
  stepContext.drawImage(picture, crop.x, crop.y, crop.width, crop.height, 0, 0, GRID * 8, GRID * 8);
  const small = canvas(GRID, GRID);
  const context = small.getContext("2d", { willReadFrequently: true }) as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
  context.imageSmoothingQuality = "high";
  context.drawImage(step, 0, 0, GRID, GRID);
  return gridFrom(context.getImageData(0, 0, GRID, GRID).data);
}

/**
 * How alike the cover and the web photo are (1 identical), as files. Both are drawn upright, as
 * the browser shows them.
 */
export async function pictureLikeness(cover: Blob, photo: Blob): Promise<number> {
  const options = { imageOrientation: "from-image" } as const;
  const [a, b] = await Promise.all([
    createImageBitmap(cover, options),
    createImageBitmap(photo, options),
  ]);
  try {
    const coverGrid = drawGrid(a, { x: 0, y: 0, width: a.width, height: a.height });
    const tries = cropsFor(a, b).map((crop) => drawGrid(b, crop));
    return bestLikeness(coverGrid, tries);
  } finally {
    a.close();
    b.close();
  }
}
