import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { documentText } from "./documentText";
import { recogniseFile } from "./importKinds";
import { linkFromFile } from "./linkFile";
import { readPlist } from "./plist";
import { mhtmlPage, webarchivePage } from "./savedPage";

// U55 part 3: older Word and LibreOffice files, pages saved from Safari, Chrome and Edge, and link
// files. The .doc and .odt are LibreOffice's copies of a Word file in test-docs/; the web archive
// holds a page written for these tests.

const file = async (name: string) =>
  new Uint8Array(await readFile(join(import.meta.dirname, "..", "test-docs", name)));

describe("older Word and LibreOffice files", () => {
  it("reads an older Word file's text, paragraphs as lines", async () => {
    const { text, pictures } = documentText(
      "doc",
      await file("Prime Rib - SPICY RIB EYE BEEF ROAST.doc"),
    );
    expect(text.split("\n").slice(0, 4)).toEqual([
      "SPICY RIB EYE BEEF ROAST",
      "",
      "1  Six pound rib eye roast",
      "1/3 - 1/2 C.  Coarse or cracked pepper (I used cracked)",
    ]);
    expect(text).toContain("Bake 325, approx 2 1/2 - 2 3/4 hrs.");
    expect(pictures).toEqual([]);
  });

  it("reads a LibreOffice file's text", async () => {
    const { text } = documentText("odt", await file("Prime Rib - SPICY RIB EYE BEEF ROAST.odt"));
    expect(text.split("\n")[0]).toBe("SPICY RIB EYE BEEF ROAST");
    expect(text).toContain("Gently pour over roast, cover & marinate overnight");
  });

  it("says when a file isn't the document it claims to be", () => {
    expect(() => documentText("doc", new TextEncoder().encode("hello"))).toThrow("not_a_document");
    expect(() => documentText("odt", new TextEncoder().encode("hello"))).toThrow("not_a_document");
  });
});

describe("pages saved in one file", () => {
  it("opens Safari's web archive into the page and its address", async () => {
    const page = webarchivePage(await file("Saved Page Shortbread.webarchive"));
    expect(page?.url).toBe("https://recipes.fennl-test.example/shortbread");
    expect(page?.html).toContain('"name": "Saved Page Shortbread"');
    expect(page?.html).toContain("325°F");
  });

  it("opens Chrome's and Edge's MHTML: quoted-printable, its charset and address", () => {
    const mhtml = [
      "From: <Saved by Blink>",
      "Snapshot-Content-Location: https://example.com/soup",
      "Subject: Soup",
      "MIME-Version: 1.0",
      'Content-Type: multipart/related; type="text/html"; boundary="----MultipartBoundary--abc"',
      "",
      "",
      "------MultipartBoundary--abc",
      "Content-Type: text/html",
      "Content-ID: <frame-1@mhtml.blink>",
      "Content-Transfer-Encoding: quoted-printable",
      "Content-Location: https://example.com/soup",
      "",
      '<html><head><meta charset=3D"utf-8"></head><body><h1>Caf=C3=A9 Soup</h1><p>A long =',
      "line</p></body></html>",
      "------MultipartBoundary--abc",
      "Content-Type: image/png",
      "Content-Transfer-Encoding: base64",
      "",
      "iVBORw0KGgo=",
      "------MultipartBoundary--abc--",
    ].join("\r\n");
    const page = mhtmlPage(new TextEncoder().encode(mhtml));
    expect(page?.url).toBe("https://example.com/soup");
    expect(page?.html).toContain("<h1>Café Soup</h1>");
    expect(page?.html).toContain("A long line");
    expect(mhtmlPage(new TextEncoder().encode("just text"))).toBeNull();
  });
});

describe("link files", () => {
  const text = (s: string) => new TextEncoder().encode(s);

  it("reads Windows' .url, macOS's .webloc (binary and XML) and Linux's .desktop links", () => {
    expect(
      linkFromFile("url", text("[InternetShortcut]\r\nURL=https://example.com/soup\r\n")),
    ).toBe("https://example.com/soup");
    // A .webloc as macOS writes it: a binary property list with its URL.
    const binary = new Uint8Array([
      98, 112, 108, 105, 115, 116, 48, 48, 209, 1, 2, 83, 85, 82, 76, 95, 16, 38, 104, 116, 116,
      112, 115, 58, 47, 47, 119, 119, 119, 46, 115, 101, 114, 105, 111, 117, 115, 101, 97, 116, 115,
      46, 99, 111, 109, 47, 115, 104, 111, 114, 116, 98, 114, 101, 97, 100, 8, 11, 15, 0, 0, 0, 0,
      0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 56,
    ]);
    expect(linkFromFile("webloc", binary)).toBe("https://www.seriouseats.com/shortbread");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>URL</key><string>https://example.com/a?b=1&amp;c=2</string></dict></plist>`;
    expect(linkFromFile("webloc", text(xml))).toBe("https://example.com/a?b=1&c=2");
    expect(
      linkFromFile("desktop", text("[Desktop Entry]\nType=Link\nURL=https://example.com/x\n")),
    ).toBe("https://example.com/x");
  });

  it("keeps only web addresses", () => {
    expect(linkFromFile("url", text("[InternetShortcut]\nURL=file:///etc/passwd\n"))).toBeNull();
    expect(
      linkFromFile("desktop", text("[Desktop Entry]\nType=Application\nURL=https://x.com\n")),
    ).toBeNull();
    expect(readPlist(text("not a plist"))).toBeNull();
  });
});

describe("recognising the new kinds", () => {
  const facts = (name: string) => ({ name, type: "", size: 10, head: new Uint8Array() });

  it("takes older Word and LibreOffice files as documents, saved pages as pages, link files as links", () => {
    expect(recogniseFile(facts("Soup.doc"))).toEqual({ kind: "document" });
    expect(recogniseFile(facts("Soup.odt"))).toEqual({ kind: "document" });
    expect(recogniseFile(facts("Soup.webarchive"))).toEqual({ kind: "webpage" });
    expect(recogniseFile(facts("Soup.mhtml"))).toEqual({ kind: "webpage" });
    expect(recogniseFile(facts("Soup.mht"))).toEqual({ kind: "webpage" });
    expect(recogniseFile(facts("Soup.url"))).toEqual({ kind: "link" });
    expect(recogniseFile(facts("Soup.webloc"))).toEqual({ kind: "link" });
    expect(recogniseFile(facts("Soup.desktop"))).toEqual({ kind: "link" });
    expect(recogniseFile(facts("Soup.pages"))).toEqual({ kind: "unreadable", reason: "pages" });
  });
});
