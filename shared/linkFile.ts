import { readPlist } from "./plist";

// Link files (U55 part 3, owner's choice 2026-12-08): what a browser or the computer saves when a
// link is dragged out to the desktop. Each holds only the page's address, so it's imported as a
// link: Windows' and Edge's .url ("[InternetShortcut]", "URL=…"), macOS's .webloc (a property
// list with a "URL"), and Linux desktops' .desktop links ("Type=Link", "URL=…").

export const LINK_FILE_ENDINGS = new Set(["url", "webloc", "desktop"]);

/** The web address a link file points to, or null when it holds none. */
export function linkFromFile(ending: string, bytes: Uint8Array): string | null {
  if (ending === "webloc") {
    const plist = readPlist(bytes);
    const url =
      plist && typeof plist === "object" && !Array.isArray(plist) && !(plist instanceof Uint8Array)
        ? plist.URL
        : null;
    return typeof url === "string" ? webAddressOnly(url) : null;
  }
  const text = new TextDecoder().decode(bytes.subarray(0, 64 * 1024));
  if (ending === "desktop" && !/^Type\s*=\s*Link\s*$/im.test(text)) return null;
  const url = /^URL\s*=\s*(.+?)\s*$/im.exec(text)?.[1];
  return url ? webAddressOnly(url) : null;
}

function webAddressOnly(text: string): string | null {
  const trimmed = text.trim();
  return /^https?:\/\/\S+$/i.test(trimmed) ? trimmed : null;
}
