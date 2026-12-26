import { LOGO_PATHS, TINY_LOGO_PATHS } from "./logoPaths";

/**
 * Fennl's logo (the owner's design, U74) as the app and the extension draw it: its shapes with
 * nothing behind them, in a gradient made of the colour scheme's own colours (`--color-logo-…`,
 * app/styles/tokens.css).
 */

/** Below this height the shapes drawn for tiny sizes are used. */
const TINY_BELOW = 24;

export function logoDrawing(height: number) {
  const tiny = height < TINY_BELOW;
  // The part of each drawing its shapes fill.
  const box = tiny
    ? { x: 2.2, y: 0, width: 11.6, height: 12 }
    : { x: 0, y: 0, width: 281, height: 326 };
  return {
    viewBox: `${box.x} ${box.y} ${box.width} ${box.height}`,
    width: Math.round((height * box.width) / box.height),
    bottom: box.height,
    paths: tiny ? TINY_LOGO_PATHS : LOGO_PATHS,
  };
}

/** The gradient's stops, top to bottom, where the owner's own gradient has them. */
export const LOGO_STOPS = [
  { offset: "0%", color: "--color-logo-a" },
  { offset: "22%", color: "--color-logo-b" },
  { offset: "37%", color: "--color-logo-c" },
  { offset: "53%", color: "--color-logo-d" },
  { offset: "68%", color: "--color-logo-e" },
  { offset: "100%", color: "--color-logo-f" },
] as const;
