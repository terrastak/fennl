import { describe, expect, it } from "vitest";
import {
  SHARPER_PHOTO_RULES,
  isBiggerPhoto,
  isSmallCover,
  noteRequest,
  siteAnswer,
  webAddress,
} from "./sharperPhotos";

// U44: the rules for sharper photos from the web.

const ID = "4b3f7c2e-9a1d-4e5f-8b6a-1c2d3e4f5a6b";
const HASH = "b".repeat(64);

describe("webAddress", () => {
  it("is an http or https address", () => {
    expect(webAddress("https://cdn.example.com/a.jpg")).toBe("https://cdn.example.com/a.jpg");
    expect(webAddress(" http://example.com/a b.jpg ")).toBe("http://example.com/a%20b.jpg");
    expect(webAddress("assets-library://asset/asset.JPG?id=1")).toBeNull();
    expect(webAddress("")).toBeNull();
    expect(webAddress(null)).toBeNull();
    expect(webAddress(`https://example.com/${"a".repeat(2001)}`)).toBeNull();
  });
});

describe("noteRequest", () => {
  const item = {
    recipeId: ID,
    imageHash: HASH,
    photoUrl: "https://x.example/a.jpg",
    pageUrl: null,
  };

  it("takes a list of recipes", () => {
    expect(noteRequest({ items: [item] })).toEqual([item]);
    expect(
      noteRequest({ items: [{ ...item, pageUrl: "https://x.example/r" }] })?.[0]?.pageUrl,
    ).toBe("https://x.example/r");
  });

  it("refuses what isn't one", () => {
    expect(noteRequest(null)).toBeNull();
    expect(noteRequest({ items: [] })).toBeNull();
    expect(noteRequest({ items: [{ ...item, recipeId: "x" }] })).toBeNull();
    expect(noteRequest({ items: [{ ...item, imageHash: "nope" }] })).toBeNull();
    expect(noteRequest({ items: [{ ...item, photoUrl: "ftp://x.example/a.jpg" }] })).toBeNull();
    expect(noteRequest({ items: [{ ...item, pageUrl: "not a page" }] })).toBeNull();
    const many = Array.from({ length: SHARPER_PHOTO_RULES.notePerRequest + 1 }, () => item);
    expect(noteRequest({ items: many })).toBeNull();
  });
});

describe("siteAnswer", () => {
  it("tells refusals, gone for good and try later apart", () => {
    expect(siteAnswer(403)).toBe("refused");
    expect(siteAnswer(401)).toBe("refused");
    expect(siteAnswer(404)).toBe("gone");
    expect(siteAnswer(410)).toBe("gone");
    expect(siteAnswer(429)).toBe("later");
    expect(siteAnswer(503)).toBe("later");
  });
});

describe("sizes", () => {
  it("takes Paprika's 280-pixel copies as small covers", () => {
    expect(isSmallCover({ width: 280, height: 210 })).toBe(true);
    expect(isSmallCover({ width: 480, height: 320 })).toBe(true);
    expect(isSmallCover({ width: 1200, height: 800 })).toBe(false);
  });

  it("wants a photo half as big again at least", () => {
    expect(isBiggerPhoto({ width: 1200, height: 800 }, { width: 280, height: 187 })).toBe(true);
    expect(isBiggerPhoto({ width: 420, height: 420 }, { width: 280, height: 280 })).toBe(true);
    expect(isBiggerPhoto({ width: 300, height: 246 }, { width: 280, height: 230 })).toBe(false);
    expect(isBiggerPhoto({ width: 96, height: 96 }, { width: 280, height: 280 })).toBe(false);
  });
});
