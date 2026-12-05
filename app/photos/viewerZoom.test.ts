import { describe, expect, it } from "vitest";
import { clamp, fileName, FITTED, fitted, maxScale, step, zoomAt, zoomWords } from "./viewerZoom";

const stage = { width: 1000, height: 800 };

describe("the photo viewer's sums", () => {
  it("fits a photo whole, never larger than it is", () => {
    expect(fitted({ width: 3000, height: 4000 }, stage)).toEqual({ width: 600, height: 800 });
    expect(fitted({ width: 2400, height: 1200 }, stage)).toEqual({ width: 1000, height: 500 });
    expect(fitted({ width: 400, height: 300 }, stage)).toEqual({ width: 400, height: 300 });
    expect(fitted({ width: 0, height: 0 }, stage)).toEqual({ width: 0, height: 0 });
  });

  it("zooms to at least 4×, more for a large photo, never past 8×", () => {
    expect(maxScale({ width: 1000, height: 1000 }, { width: 800, height: 800 })).toBe(4);
    expect(maxScale({ width: 3000, height: 4000 }, { width: 600, height: 800 })).toBe(8);
    expect(maxScale({ width: 2400, height: 3200 }, { width: 600, height: 800 })).toBe(8);
    expect(maxScale({ width: 1500, height: 2000 }, { width: 600, height: 800 })).toBe(5);
  });

  it("keeps the photo inside the stage", () => {
    const fit = { width: 600, height: 800 };
    // Twice as large: 1200 × 1600 can move 100 sideways and 400 up or down.
    expect(clamp({ scale: 2, x: 500, y: -900 }, fit, stage)).toEqual({ scale: 2, x: 100, y: -400 });
    // Fitted, it stays in the middle.
    expect(clamp({ scale: 1, x: 50, y: 50 }, fit, stage)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it("zooms at a point, keeping that point where it is", () => {
    const fit = { width: 1000, height: 800 };
    const view = zoomAt(FITTED, 2, 200, 100, fit, stage, 4);
    expect(view).toEqual({ scale: 2, x: -200, y: -100 });
    // The point under the pointer is the same part of the photo before and after.
    expect((200 - view.x) / view.scale).toBe(200);
    // Back to 1 is fitted again.
    expect(zoomAt(view, 0.5, 0, 0, fit, stage, 4)).toEqual(FITTED);
    // Never past the most.
    expect(zoomAt(FITTED, 20, 0, 0, fit, stage, 4).scale).toBe(4);
  });

  it("steps in and out", () => {
    expect(step(1, 1, 8)).toBe(1.5);
    expect(step(1.5, 1, 8)).toBe(2);
    expect(step(2.4, 1, 8)).toBe(3);
    expect(step(4, 1, 5)).toBe(5);
    expect(step(5, 1, 5)).toBe(5);
    expect(step(2.4, -1, 8)).toBe(2);
    expect(step(1.5, -1, 8)).toBe(1);
    expect(step(1, -1, 8)).toBe(1);
  });

  it("says the zoom in words", () => {
    expect(zoomWords(1)).toBe("Fit");
    expect(zoomWords(2)).toBe("200%");
    expect(zoomWords(1.5)).toBe("150%");
  });

  it("names a saved photo after its recipe", () => {
    expect(fileName("Lemon Cake", 1, 3, "image/webp")).toBe("Lemon Cake 2.webp");
    expect(fileName("Lemon Cake", 0, 1, "image/jpeg")).toBe("Lemon Cake.jpg");
    expect(fileName('Mom\'s 1/2 batch: "best"', 0, 1, "image/png")).toBe(
      "Mom's 1 2 batch best.png",
    );
    expect(fileName("  ", 0, 1, "")).toBe("Photo.jpg");
  });
});
