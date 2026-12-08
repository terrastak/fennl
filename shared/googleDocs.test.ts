import { describe, expect, it } from "vitest";
import { googleDocFromShortcut, googleDocId, googleDocWordUrl } from "./googleDocs";

const ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abc";

describe("Google Docs", () => {
  it("finds a doc's id in its address, and nothing in other addresses", () => {
    expect(googleDocId(`https://docs.google.com/document/d/${ID}/edit?usp=sharing`)).toBe(ID);
    expect(googleDocId(`https://docs.google.com/document/u/1/d/${ID}/edit`)).toBe(ID);
    expect(googleDocId(`https://docs.google.com/spreadsheets/d/${ID}/edit`)).toBeNull();
    expect(googleDocId("https://example.com/document/d/abc")).toBeNull();
    expect(googleDocId("not a link")).toBeNull();
  });

  it("reads Drive for desktop's .gdoc shortcut", () => {
    const text = (s: string) => new TextEncoder().encode(s);
    expect(googleDocFromShortcut(text(JSON.stringify({ doc_id: ID, email: "a@b.c" })))).toBe(
      `https://docs.google.com/document/d/${ID}/edit`,
    );
    const url = `https://docs.google.com/document/d/${ID}/edit?usp=drivesdk`;
    expect(googleDocFromShortcut(text(JSON.stringify({ url, doc_id: ID })))).toBe(url);
    expect(googleDocFromShortcut(text("{}"))).toBeNull();
    expect(googleDocFromShortcut(text("not json"))).toBeNull();
  });

  it("gives the Word download address", () => {
    expect(googleDocWordUrl(ID)).toBe(
      `https://docs.google.com/document/d/${ID}/export?format=docx`,
    );
  });
});
