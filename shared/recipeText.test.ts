import { describe, expect, it } from "vitest";
import { sourceKindOf } from "./recipeText";

describe("the kind of source, from the boxes filled in", () => {
  const source = (fields: Partial<Record<"name" | "url" | "author" | "page", string>>) => ({
    name: null,
    url: null,
    author: null,
    page: null,
    ...fields,
  });
  it("a web address is a website, an author or page without one a book, a name alone a person", () => {
    expect(sourceKindOf(source({ name: "Food Network", url: "https://foodnetwork.com/x" }))).toBe(
      "website",
    );
    expect(sourceKindOf(source({ url: "https://example.com", author: "Nigella" }))).toBe("website");
    expect(sourceKindOf(source({ name: "Salt Fat Acid Heat", page: "42" }))).toBe("cookbook");
    expect(sourceKindOf(source({ name: "Salt Fat Acid Heat", author: "Samin Nosrat" }))).toBe(
      "cookbook",
    );
    expect(sourceKindOf(source({ name: "Grandma Ruth" }))).toBe("person");
    expect(sourceKindOf(source({ name: "  " }))).toBeNull();
    expect(sourceKindOf(source({}))).toBeNull();
  });
});
