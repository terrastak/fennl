import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { webImportCost } from "./webImportCost";

const page = (body: string, data?: object) =>
  `<!DOCTYPE html><html><head><title>Stew</title>${
    data ? `<script type="application/ld+json">${JSON.stringify(data)}</script>` : ""
  }</head><body>${body}</body></html>`;

const STORY = `<article><h1>Grandma's stew</h1><p>${"We made this every winter, with carrots, onions and a long slow simmer. ".repeat(4)}</p></article>`;

describe("webImportCost", () => {
  it("is free for a page whose recipe data is whole", () => {
    const html = readFileSync("test_pages/tasteofhome-big-soft-ginger-cookies.html", "utf8");
    expect(
      webImportCost(html, "https://www.tasteofhome.com/recipes/big-soft-ginger-cookies/"),
    ).toBe("free");
  });

  it("uses the AI for a page without recipe data, unless there's too little to read", () => {
    expect(webImportCost(page(STORY), "https://example.com/stew")).toBe("page");
    expect(webImportCost(page("<p>No recipe here.</p>"), "https://example.com/x")).toBe("free");
  });

  it("uses the AI to fill in recipe data that leaves out the directions", () => {
    const data = {
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: "Grandma's stew",
      recipeIngredient: ["2 carrots", "1 onion"],
    };
    expect(webImportCost(page(STORY, data), "https://example.com/stew")).toBe("fill");
  });
});
