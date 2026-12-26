// Makes every icon file from the owner's logo (image_assets/, U74): run again when those change.
//
//   node scripts/make-icons.mjs
//
// image_assets/Fennl-Main-Icon.svg  the navy app icon: Home Screens and the browsers' stores
// image_assets/Fennl-Main-Logo.svg  the logo alone: its shapes go to shared/logoPaths.ts, for the
//                                   app to colour by scheme; and set on the icon's navy here where
//                                   a phone cuts the icon's corners itself (it needs a full square)
// image_assets/Fennl-Favicon.svg    drawn for 16 pixels: its shapes, without the navy square, for
//                                   browser tabs, the toolbar button and the mark at tiny sizes
// (Fennl-Main-Monochrome.svg is for branding and print; nothing in the app uses it yet.)

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const root = join(import.meta.dirname, "..");
const art = (name) => join(root, "image_assets", name);
const FAVICON = readFileSync(art("Fennl-Favicon.svg"), "utf8");
const ICON = readFileSync(art("Fennl-Main-Icon.svg"), "utf8");
const LOGO = readFileSync(art("Fennl-Main-Logo.svg"), "utf8");

/** A drawing's shapes, without its colours or background. */
const paths = (svg) =>
  [...svg.matchAll(/<path[^>]* d="([^"]+)"/g)].map(([, d]) => d.replace(/\s+/g, " ").trim());

/**
 * The tiny logo in a square of its own size, with nothing behind it. A browser's tabs and toolbar
 * can be light or dark: a tab's icon has a brighter gradient for dark ones; the toolbar button's
 * is one picture, in a teal that shows on both.
 */
const tiny = (top, bottom, dark) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1.98 2 12 12"><style>.a{stop-color:${top}}.b{stop-color:${bottom}}${
    dark
      ? `@media (prefers-color-scheme:dark){.a{stop-color:${dark[0]}}.b{stop-color:${dark[1]}}}`
      : ""
  }</style><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="12"><stop class="a" offset="0"/><stop class="b" offset="1"/></linearGradient><g transform="translate(0 2)" fill="url(#g)">${paths(
    FAVICON,
  )
    .map((d) => `<path d="${d}"/>`)
    .join("")}</g></svg>\n`;
const TOOLBAR = tiny("#17a394", "#0f8f86");

const image = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
/** The icon's own navy, top to bottom. */
const NAVY = [
  ...ICON.match(/<linearGradient id="Navy"[\s\S]*?<\/linearGradient>/)[0].matchAll(
    /offset="([^"]+)" stop-color="([^"]+)"/g,
  ),
].map(([, at, color]) => `${color} ${at}`);

/** The drawing at `size`, with `margin` pixels of nothing around it. */
const drawn = (svg, size, margin = 0) =>
  `<img src="${image(svg)}" style="display:block;width:${size - 2 * margin}px;margin:${margin}px">`;
/** The logo on a full square of the icon's navy, `share` of its height tall. */
const square = (size, share) =>
  `<div style="width:${size}px;height:${size}px;display:grid;place-items:center;background:linear-gradient(${NAVY.join(",")})"><img src="${image(LOGO)}" style="height:${size * share}px"></div>`;

const files = [
  ["public/icons/icon-192.png", 192, drawn(ICON, 192)],
  ["public/icons/icon-512.png", 512, drawn(ICON, 512)],
  // Android cuts it to a circle or other shape: the logo stays inside the middle 80%.
  ["public/icons/icon-maskable-512.png", 512, square(512, 0.56)],
  // iPhones and iPads round the corners themselves.
  ["public/icons/apple-touch-icon.png", 180, square(180, 0.7)],
  ["extension/icons/icon-16.png", 16, drawn(TOOLBAR, 16)],
  ["extension/icons/icon-32.png", 32, drawn(TOOLBAR, 32)],
  ["extension/icons/icon-48.png", 48, drawn(ICON, 48)],
  // The Chrome Web Store asks for 96 pixels of drawing in 128.
  ["extension/icons/icon-128.png", 128, drawn(ICON, 128, 16)],
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, html] of files) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${html}</body>`);
  await page.evaluate("Promise.all([...document.images].map((i) => i.decode()))");
  writeFileSync(join(root, file), await page.screenshot({ omitBackground: true }));
  console.log(file);
}
await browser.close();

writeFileSync(
  join(root, "public/icons/icon.svg"),
  tiny("#17a394", "#0b7f78", ["#c9f6ee", "#2dd4bf"]),
);
const list = (name, svg) =>
  `export const ${name}: readonly string[] = ${JSON.stringify(paths(svg), null, 2)};\n`;
writeFileSync(
  join(root, "shared/logoPaths.ts"),
  `// Made by scripts/make-icons.mjs from the owner's logo (image_assets/). Not edited by hand.

/** The logo's shapes, in 281 × 326. */
${list("LOGO_PATHS", LOGO)}
/** The ones drawn for tiny sizes, in 16 × 12. */
${list("TINY_LOGO_PATHS", FAVICON)}`,
);
