// Writes e2e/durations.json: how many seconds each browser test file took (its desktop and phone
// runs together), and its speed checks (@alone) apart, from Playwright's JSON reports. The browser
// tests' machines are given files by these times (scripts/pick-e2e.mjs), so they finish together.
//
//   node scripts/e2e-durations.mjs <report.json> [<report.json> ...]
//
// Every run of the browser tests on CI keeps its machines' reports for a week (the artifacts named
// "browser-times-<n>" of a "Full browser tests" run); refresh from one when tests were added or
// got slower. Retried tests count their first try only, so a flaky test doesn't look slow.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = join(dirname(new URL(import.meta.url).pathname), "..");
const files = {};
const alone = {};
/** Each file's tests by the line they start on, so a long file can be shared between machines. */
const lines = {};
/** Files with more than this many seconds of tests keep their tests' times by line too. */
const SHARED_OVER = 60;

function walk(suite, file) {
  const here = suite.file ?? file;
  for (const spec of suite.specs ?? []) {
    const name = (spec.file ?? here ?? "").replace(/^.*?([^/]+)\.spec\.ts$/, "$1");
    if (!name || name === spec.file) continue;
    const speed = (spec.tags ?? []).some((t) => t === "alone" || t === "@alone");
    for (const test of spec.tests ?? []) {
      if (test.projectName === "setup") continue;
      const first = test.results?.[0];
      if (!first || first.status === "skipped") continue;
      const into = speed ? alone : files;
      into[name] = (into[name] ?? 0) + first.duration / 1000;
      // Speed checks are kept by line too (machines leave them for the end), so every test's
      // line is there and pick-e2e can tell the file hasn't changed since.
      if (spec.line) {
        const byLine = (lines[name] ??= {});
        byLine[spec.line] = (byLine[spec.line] ?? 0) + first.duration / 1000;
      }
    }
  }
  for (const child of suite.suites ?? []) walk(child, here);
}

const reports = process.argv.slice(2);
// Files the reports don't cover keep their earlier times (a report of a few files updates those).
let earlier = { files: {}, alone: {}, lines: {} };
try {
  earlier = JSON.parse(readFileSync(join(root, "e2e/durations.json"), "utf8"));
} catch {
  // None yet.
}
if (reports.length === 0) {
  console.error("Give one or more Playwright JSON reports.");
  process.exit(1);
}
for (const path of reports) {
  const report = JSON.parse(readFileSync(path, "utf8"));
  for (const suite of report.suites ?? []) walk(suite);
}

const rounded = (o) =>
  Object.fromEntries(
    Object.keys(o)
      .sort()
      .map((k) => [k, Math.round(o[k] * 10) / 10]),
  );
const measured = new Set([...Object.keys(files), ...Object.keys(alone)]);
for (const kind of ["files", "alone", "lines"]) {
  for (const [name, value] of Object.entries(earlier[kind] ?? {})) {
    if (measured.has(name)) continue;
    ({ files, alone, lines })[kind][name] = value;
  }
}
const long = Object.keys(lines).filter((name) => (files[name] ?? 0) > SHARED_OVER);
const out = {
  measured: new Date().toISOString().slice(0, 10),
  files: rounded(files),
  alone: rounded(alone),
  lines: Object.fromEntries(long.sort().map((name) => [name, rounded(lines[name])])),
};
writeFileSync(join(root, "e2e/durations.json"), `${JSON.stringify(out, null, 2)}\n`);
const total = Object.values(files).reduce((a, b) => a + b, 0);
console.log(
  `${Object.keys(files).length} files, ${Math.round(total)} s of tests, ${Math.round(
    Object.values(alone).reduce((a, b) => a + b, 0),
  )} s of speed checks`,
);
