// Measuring words without drawing them (U43 part 3: the recipe list's source column grows to its
// longest source), with a canvas that's never shown.

let context: CanvasRenderingContext2D | null | undefined;

/** An element's font, as a canvas takes it; "" when there's none to read. */
export function fontOf(element: Element | null): string {
  if (!element) return "";
  const style = getComputedStyle(element);
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

/** How wide the words are in the font, in CSS pixels (0 when they can't be measured). */
export function textWidth(text: string, font: string): number {
  if (context === undefined) {
    context =
      typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  }
  if (!context || !font || !text) return 0;
  context.font = font;
  return context.measureText(text).width;
}

/** The widest of the words, in CSS pixels. */
export function widestText(texts: readonly (string | null)[], font: string): number {
  let widest = 0;
  for (const text of texts) if (text) widest = Math.max(widest, textWidth(text, font));
  return widest;
}
