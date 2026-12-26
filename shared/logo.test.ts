/// <reference types="node" />
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { logoDrawing } from "./logo";

// The owner's files in image_assets/ stay the master copy of the logo (U74): what the app, the
// extension and the front page draw must be those shapes (scripts/make-icons.mjs).

const shapes = (file: string) =>
  [
    ...readFileSync(new URL(`../${file}`, import.meta.url), "utf8").matchAll(
      /<path[^>]*\sd="([^"]+)"/g,
    ),
  ].map((match) => (match[1] as string).replace(/\s+/g, " ").trim());

it("draws the owner's shapes, the tiny ones below 24 pixels", () => {
  expect(logoDrawing(38).paths).toEqual(shapes("image_assets/Fennl-Main-Logo.svg"));
  expect(logoDrawing(18).paths).toEqual(shapes("image_assets/Fennl-Favicon.svg"));
  expect(shapes("public/icons/icon.svg")).toEqual(shapes("image_assets/Fennl-Favicon.svg"));
  for (const page of ["site/index.html", "site/join.html"]) {
    expect(shapes(page)).toEqual(
      expect.arrayContaining(shapes("image_assets/Fennl-Main-Logo.svg")),
    );
  }
});
