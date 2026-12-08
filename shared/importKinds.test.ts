import { describe, expect, it } from "vitest";
import { groupDrop, recogniseFile, webAddress, type FileFacts } from "./importKinds";

const bytes = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));
const file = (name: string, head: Uint8Array | string = "", type = "", size = 100): FileFacts => ({
  name,
  type,
  size,
  head: typeof head === "string" ? bytes(head) : head,
});

describe("recogniseFile", () => {
  it("knows each kind by its ending", () => {
    expect(recogniseFile(file("My Recipes.paprikarecipes", "PK\x03\x04")).kind).toBe("paprika");
    expect(recogniseFile(file("Cookbook.PDF")).kind).toBe("pdf");
    expect(recogniseFile(file("chili.docx", "PK\x03\x04")).kind).toBe("document");
    expect(recogniseFile(file("notes.md")).kind).toBe("document");
    expect(recogniseFile(file("page.htm")).kind).toBe("webpage");
    expect(recogniseFile(file("card.HEIC")).kind).toBe("photo");
  });

  it("knows a file by its first bytes when the ending says nothing", () => {
    expect(recogniseFile(file("scan", "%PDF-1.7")).kind).toBe("pdf");
    expect(recogniseFile(file("IMG", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).kind).toBe("photo");
    expect(recogniseFile(file("shot", "RIFF\0\0\0\0WEBPVP8 ")).kind).toBe("photo");
    expect(recogniseFile(file("photo", "\0\0\0\x18ftypheic")).kind).toBe("photo");
    expect(recogniseFile(file("recipe", "{\\rtf1\\ansi")).kind).toBe("document");
    expect(recogniseFile(file("saved", "\xEF\xBB\xBF  <!DOCTYPE html><html>")).kind).toBe(
      "webpage",
    );
    expect(recogniseFile(file("x", "", "image/png")).kind).toBe("photo");
  });

  it("says why a file can't be read, where it can say how to fix it", () => {
    expect(recogniseFile(file("menu.pages"))).toEqual({ kind: "unreadable", reason: "pages" });
    expect(recogniseFile(file("old.doc"))).toEqual({ kind: "unreadable", reason: "doc" });
    expect(recogniseFile(file("libre.odt"))).toEqual({ kind: "unreadable", reason: "odt" });
    expect(recogniseFile(file("empty.pdf", "", "", 0))).toEqual({
      kind: "unreadable",
      reason: "empty",
    });
    expect(recogniseFile(file("export.mxp", "@@@@@"))).toEqual({
      kind: "unreadable",
      reason: "unknown",
    });
  });
});

describe("groupDrop", () => {
  it("puts every photo together and every other file on its own", () => {
    const groups = groupDrop([
      { file: "a.jpg", recognised: { kind: "photo" } },
      { file: "b.pdf", recognised: { kind: "pdf" } },
      { file: "c.jpg", recognised: { kind: "photo" } },
      { file: "d.pages", recognised: { kind: "unreadable", reason: "pages" } },
    ]);
    expect(groups).toEqual([
      { kind: "photo", files: ["a.jpg", "c.jpg"] },
      { kind: "pdf", files: ["b.pdf"] },
      { kind: "unreadable", reason: "pages", files: ["d.pages"] },
    ]);
  });
});

describe("webAddress", () => {
  it("takes a web address on its own, nothing else", () => {
    expect(webAddress(" https://example.com/recipe/1 ")).toBe("https://example.com/recipe/1");
    expect(webAddress("2 cups flour")).toBeNull();
    expect(webAddress("see https://example.com")).toBeNull();
    expect(webAddress("ftp://example.com/x")).toBeNull();
  });
});
