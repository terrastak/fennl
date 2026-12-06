import { describe, expect, it } from "vitest";
import { GRID, SAME_PICTURE, bestLikeness, cropsFor, gridFrom, likeness } from "./samePicture";

// U44: telling Paprika's small cover and the recipe site's photo are the same picture.

/** A GRID × GRID picture from a function of each cell's place. */
function picture(colour: (x: number, y: number) => [number, number, number]): Float32Array {
  const rgba: number[] = [];
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) rgba.push(...colour(x, y), 255);
  }
  return gridFrom(rgba);
}

let seed = 1;
const noise = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

const dish = picture((x, y) => {
  const d = Math.hypot(x - 12, y - 12);
  return d < 8 ? [200 - d * 5, 120 + d * 4, 60] : [235, 230, 220 - y];
});

describe("likeness", () => {
  it("is 1 for the same picture, and stays high recompressed", () => {
    expect(likeness(dish, dish)).toBeCloseTo(1, 5);
    const recompressed = dish.map((v) => Math.min(255, Math.max(0, v + (noise() - 0.5) * 12)));
    expect(likeness(dish, recompressed)).toBeGreaterThan(SAME_PICTURE);
    // A little brighter all over (another site's processing).
    expect(
      likeness(
        dish,
        dish.map((v) => Math.min(255, v * 1.05 + 4)),
      ),
    ).toBeGreaterThan(SAME_PICTURE);
  });

  it("is low for another picture", () => {
    const other = picture((x, y) => [x * 10, 255 - y * 9, (x * y) % 255]);
    expect(likeness(dish, other)).toBeLessThan(0.5);
    const random = picture(() => [noise() * 255, noise() * 255, noise() * 255]);
    expect(likeness(dish, random)).toBeLessThan(0.5);
  });

  it("compares plain pictures by their colour", () => {
    const white = picture(() => [250, 250, 250]);
    expect(
      likeness(
        white,
        picture(() => [252, 251, 249]),
      ),
    ).toBeGreaterThan(SAME_PICTURE);
    expect(
      likeness(
        white,
        picture(() => [20, 20, 20]),
      ),
    ).toBeLessThan(0.1);
    expect(likeness(white, dish)).toBeLessThan(0.5);
  });

  it("takes the best of the crops tried", () => {
    const other = picture((x) => [x * 10, 0, 0]);
    expect(bestLikeness(dish, [other, dish])).toBeCloseTo(1, 5);
  });
});

describe("cropsFor", () => {
  it("compares all of a photo the same shape", () => {
    expect(cropsFor({ width: 280, height: 210 }, { width: 1200, height: 902 })).toEqual([
      { x: 0, y: 0, width: 1200, height: 902 },
    ]);
  });

  it("trims a wider photo at the sides, from the middle and either end", () => {
    expect(cropsFor({ width: 280, height: 280 }, { width: 1200, height: 800 })).toEqual([
      { x: 200, y: 0, width: 800, height: 800 },
      { x: 0, y: 0, width: 800, height: 800 },
      { x: 400, y: 0, width: 800, height: 800 },
    ]);
  });

  it("trims a taller photo at the top and bottom", () => {
    expect(cropsFor({ width: 280, height: 280 }, { width: 600, height: 900 })).toEqual([
      { x: 0, y: 150, width: 600, height: 600 },
      { x: 0, y: 0, width: 600, height: 600 },
      { x: 0, y: 300, width: 600, height: 600 },
    ]);
  });
});
