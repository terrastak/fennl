// Building the extension's own pages (the panel, popup.ts, and the setup step, setup.ts).

/** An element with text (never HTML, so a name can't inject anything). */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function button(text: string, primary: boolean, onClick: () => void): HTMLButtonElement {
  const b = el("button", text, primary ? "primary" : "secondary");
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

/** Fennl's mark in its blue circle, as on the toolbar button. */
export function fennlMark(): HTMLElement {
  const circle = el("span", undefined, "mark");
  circle.setAttribute("aria-hidden", "true");
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M12 21V10M12 10 6 3M12 10l6-7M12 14l-4-4M12 14l4-4");
  svg.append(path);
  circle.append(svg);
  return circle;
}
