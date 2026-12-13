// Builds the browser extension (phase E5) for every browser (U55 part 5), from the one code in
// extension/:
//   dist-extension/          Chrome and Edge (and browsers built on Chrome)
//   dist-extension-firefox/  Firefox (a background script rather than a service worker, and its id)
//   dist-extension-safari/   Safari, for "Add Temporary Extension…" on a Mac, or Apple's packager
//                            (docs/setup/u55-browser-extensions.md)
// plus a .zip of each for the browsers' stores or for loading by hand.
//
//   FENNL_ORIGIN=https://beta.fennl.app node scripts/build-extension.mjs
//
// The extension talks to one Fennl address, chosen here and never written into the code: CI
// passes the app's address (the GitHub variable APP_HOSTNAME); without one it's the local
// preview server the browser tests use.

import {
  cpSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { zipSync } from "fflate";
import { build } from "vite";

const root = join(import.meta.dirname, "..");
const source = join(root, "extension");
// FENNL_EXTENSION_OUT: another folder for the Chrome build. The browser tests give each of their
// workers its own, so one worker's build never rewrites the extension another's browser is using.
const out = process.env.FENNL_EXTENSION_OUT
  ? resolve(root, process.env.FENNL_EXTENSION_OUT)
  : join(root, "dist-extension");
const outFor = {
  firefox: join(root, "dist-extension-firefox"),
  safari: join(root, "dist-extension-safari"),
};
const origin = (process.env.FENNL_ORIGIN ?? "http://localhost:4173").replace(/\/+$/, "");
if (!/^https?:\/\/[^/]+$/.test(origin)) {
  throw new Error(`FENNL_ORIGIN must be an address like https://beta.fennl.app, not ${origin}`);
}

// The browser tests' build (FENNL_EXTENSION_TEST=1): the panel can be told which tab to import,
// and the extension may read any page, since a test can't click Chrome's toolbar. Never shipped.
const test = process.env.FENNL_EXTENSION_TEST === "1";

for (const dir of test ? [out] : [out, ...Object.values(outFor)]) {
  rmSync(dir, { recursive: true, force: true });
}
mkdirSync(out, { recursive: true });

const shared = {
  configFile: false,
  root: source,
  logLevel: "warn",
  define: { __FENNL_ORIGIN__: JSON.stringify(origin), __FENNL_TEST__: JSON.stringify(test) },
};

// The panel and the setup step: HTML pages with their scripts and styles.
await build({
  ...shared,
  base: "./",
  build: {
    outDir: out,
    emptyOutDir: false,
    rollupOptions: { input: [join(source, "popup.html"), join(source, "setup.html")] },
  },
});

// The script on Fennl's pages (content scripts can't be modules; the connect page's own script
// joined it in U55 part 5) and the background script: one classic script each.
for (const [entry, name] of [
  ["page", "fennlPage"],
  ["background", "fennlBackground"],
]) {
  await build({
    ...shared,
    build: {
      outDir: out,
      emptyOutDir: false,
      lib: {
        entry: join(source, `${entry}.ts`),
        formats: ["iife"],
        name,
        fileName: () => `${entry}.js`,
      },
    },
  });
}

const manifest = readFileSync(join(source, "manifest.json"), "utf8").replaceAll(
  "__FENNL_ORIGIN__",
  origin,
);
const manifestJson = JSON.parse(manifest);
if (test) manifestJson.host_permissions.push("<all_urls>");
const manifestText = JSON.stringify(manifestJson, null, 2);
writeFileSync(join(out, "manifest.json"), manifestText);
cpSync(join(source, "icons"), join(out, "icons"), { recursive: true });

/** Each browser's manifest: Chrome's, with what that browser needs instead. */
function manifestFor(browser) {
  const m = structuredClone(manifestJson);
  if (browser === "firefox") {
    // Firefox runs the background script as a page script rather than a service worker, and
    // needs an id of its own for its store. Since November 2025 its store requires every new
    // extension to declare the data it sends, which Firefox shows at install (140 and later):
    // the recipe pages and photos the person imports, and those pages' addresses
    // (docs/setup/extension-store-disclosures.md).
    m.background = { scripts: ["background.js"] };
    m.browser_specific_settings = {
      gecko: {
        id: "extension@fennl.app",
        strict_min_version: "140.0",
        data_collection_permissions: { required: ["websiteContent", "browsingActivity"] },
      },
    };
  }
  return m;
}

/** Every file in a folder, at the top level of the archive (as the stores expect). */
function zipFolder(dir, zipName) {
  const files = {};
  const walk = (folder) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) walk(path);
      else files[relative(dir, path)] = readFileSync(path);
    }
  };
  walk(dir);
  writeFileSync(join(root, zipName), zipSync(files));
}

const { version } = manifestJson;
if (!test) {
  zipFolder(out, `fennl-extension-${version}.zip`);
  for (const [browser, dir] of Object.entries(outFor)) {
    cpSync(out, dir, { recursive: true });
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifestFor(browser), null, 2));
    zipFolder(dir, `fennl-extension-${version}-${browser}.zip`);
  }
}
console.log(
  `Built the Fennl extension ${version} for ${origin}${test ? " (for tests, Chrome only)" : " for Chrome and Edge, Firefox and Safari"}`,
);
