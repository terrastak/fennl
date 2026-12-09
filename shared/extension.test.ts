import { describe, expect, it } from "vitest";
import { extensionBrowser } from "./extension";

const UA = {
  chromeMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  edgeWin:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  firefoxMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:133.0) Gecko/20100101 Firefox/133.0",
  safariMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  chromeIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  firefoxAndroid: "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0",
};

describe("extensionBrowser", () => {
  it("names the computer's browser", () => {
    expect(extensionBrowser(UA.chromeMac)).toBe("chrome");
    expect(extensionBrowser(UA.edgeWin)).toBe("edge");
    expect(extensionBrowser(UA.firefoxMac)).toBe("firefox");
    expect(extensionBrowser(UA.safariMac)).toBe("safari");
  });

  it("offers Safari on an iPhone and an iPad, and nothing for other iPhone browsers or Android", () => {
    expect(extensionBrowser(UA.safariIphone, true)).toBe("safari");
    // An iPad asking for the computer version looks like a Mac with touch.
    expect(extensionBrowser(UA.safariMac, true)).toBe("safari");
    expect(extensionBrowser(UA.chromeIphone, true)).toBe("none");
    expect(extensionBrowser(UA.chromeAndroid, true)).toBe("none");
    expect(extensionBrowser(UA.firefoxAndroid, true)).toBe("none");
  });
});
