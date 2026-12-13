import { describe, expect, it } from "vitest";
import { recipeName } from "./recipeName";

describe("the name the small window shows (U61)", () => {
  it("takes the page's title without the site's name", () => {
    expect(recipeName("<title>Classic Lemon Bars | Sally&#39;s Baking</title>")).toBe(
      "Classic Lemon Bars",
    );
    expect(recipeName("<title>Big Soft Ginger Cookies - Taste of Home</title>")).toBe(
      "Big Soft Ginger Cookies",
    );
    expect(recipeName("<title>Mac &amp; Cheese</title>")).toBe("Mac & Cheese");
    expect(recipeName("<title>Gâteau – Recettes</title>")).toBe("Gâteau");
  });

  it("prefers the recipe's own name from the page's recipe data", () => {
    const data = JSON.stringify({
      "@graph": [{ "@type": "WebPage" }, { "@type": ["Recipe"], name: "Big Soft Ginger Cookies" }],
    });
    expect(
      recipeName(
        `<title>Ginger Cookies Recipe: How to Make It</title><script type="application/ld+json">${data}</script>`,
      ),
    ).toBe("Big Soft Ginger Cookies");
    expect(
      recipeName('<title>Stew - Blog</title><script type="application/ld+json">{oops</script>'),
    ).toBe("Stew");
  });

  it("says nothing for a page with no title worth showing", () => {
    expect(recipeName("<p>no title</p>")).toBeNull();
    expect(recipeName("<title>  </title>")).toBeNull();
    expect(recipeName(`<title>${"a".repeat(120)}</title>`)?.length).toBe(90);
  });
});
