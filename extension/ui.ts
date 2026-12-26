import { logoDrawing, LOGO_STOPS } from "../shared/logo";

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

/** Fennl's mark (the owner's logo, U74), beside a title that says its name. */
export function fennlMark(): SVGElement {
  const draw = (tag: string, attributes: Record<string, string>, ...children: SVGElement[]) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  };
  const { viewBox, bottom, paths } = logoDrawing(28);
  const stops = LOGO_STOPS.map(({ offset, color }) => {
    const stop = draw("stop", { offset });
    stop.style.setProperty("stop-color", `var(${color})`);
    return stop;
  });
  const down = { x1: "0", y1: "0", x2: "0", y2: String(bottom) };
  return draw(
    "svg",
    { class: "mark", viewBox, "aria-hidden": "true" },
    draw("linearGradient", { id: "logo", gradientUnits: "userSpaceOnUse", ...down }, ...stops),
    draw("g", { fill: "url(#logo)" }, ...paths.map((d) => draw("path", { d }))),
  );
}
