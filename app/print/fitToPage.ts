import { FIT_RANGE } from "../../shared/print";

// Fit to page (owner's choice 2026-12-22): each recipe's text as large as fits it on one page,
// from Small up to Large. A copy of the recipes is laid out out of sight at a page's width, and
// each one's text size is found by trying sizes until it's as large as fits the page's height.
//
// The paper isn't known (Letter in the US, A4 in most other places), so the page is the smaller
// of the two each way: A4's width and Letter's height, less the 0.6 in margins (booklet.ts),
// with a little room kept spare for browsers that lay printed text out a touch larger.

const INCH = 96;
export const FIT_PAGE = {
  width: (8.27 - 1.2) * INCH,
  height: (11 - 1.2) * INCH * 0.97,
} as const;

/** How a recipe fitted: its text size (1 is Standard), and whether it fits on one page. */
export interface Fitted {
  fit: number;
  fits: boolean;
}

/** The CSS a recipe is printed with at a size: larger text gives the ingredients more room. */
export function fitStyle(fit: number): Record<string, string> {
  return { "--fit": fit.toFixed(3), "--steps": fit > 1.15 ? "1.5fr" : "2fr" };
}

function apply(element: HTMLElement, fit: number) {
  for (const [name, value] of Object.entries(fitStyle(fit))) {
    element.style.setProperty(name, value);
  }
}

/** The largest size, within the range, at which `element` is no taller than `height`. */
export function fitOne(element: HTMLElement, height = FIT_PAGE.height): Fitted {
  const tooTall = (fit: number) => {
    apply(element, fit);
    return element.getBoundingClientRect().height > height;
  };
  const { min, max } = FIT_RANGE;
  if (tooTall(min)) return { fit: min, fits: false };
  if (!tooTall(max)) return { fit: max, fits: true };
  let fits = min;
  let over = max;
  // Seven halvings: within half a percent of the largest size that fits.
  for (let i = 0; i < 7; i++) {
    const mid = (fits + over) / 2;
    if (tooTall(mid)) over = mid;
    else fits = mid;
  }
  return { fit: Math.floor(fits * 1000) / 1000, fits: true };
}
