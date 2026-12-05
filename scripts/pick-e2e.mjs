// Picks the browser tests a change needs (owner's choice 2026-12-05: pull request checks under
// 5 minutes; every browser test still runs on main after each merge). Reads the changed files
// from git, follows the imports to find every screen a change can reach, and matches them against
// e2e/areas.mjs. Anything it can't place runs every test.
//
//   node scripts/pick-e2e.mjs <base commit> [<head commit>]   (prints the choice)
//   node scripts/pick-e2e.mjs --all                           (every test, for main)
//
// In GitHub Actions it also writes `files` (the test files, empty for all), `shards` (a JSON list
// of machine numbers) and `total` to $GITHUB_OUTPUT, and why to the run's summary page.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import {
  ALWAYS,
  AREAS,
  NO_BROWSER_TESTS,
  ON_ANY_APP_CHANGE,
  RUN_ALL,
  SAMPLE_FOLDERS,
} from "../e2e/areas.mjs";

/**
 * Tests counted here per machine. The count misses tests made in loops (374 counted for 516 run on
 * 2026-12-05), so 47 counted is about 65 run: about 2 minutes on one machine.
 */
const TESTS_PER_MACHINE = 47;
const MAX_MACHINES = 8;
const SOURCE_FOLDERS = ["app", "shared", "worker", "extension", "e2e"];
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".mjs", ".jsx"];

const root = join(dirname(new URL(import.meta.url).pathname), "..");

function globToRegExp(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      out += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (c === "*") out += "[^/]*";
    else out += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}
const matcher = (globs) => {
  const res = globs.map(globToRegExp);
  return (path) => res.some((re) => re.test(path));
};

function listFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(join(root, d))) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const path = d ? `${d}/${name}` : name;
      if (statSync(join(root, path)).isDirectory()) walk(path);
      else out.push(path);
    }
  };
  if (existsSync(join(root, dir))) walk(dir);
  return out;
}

/** Who imports whom, from the relative imports in the source folders. */
function importersByFile() {
  const files = new Set(SOURCE_FOLDERS.flatMap(listFiles));
  const importers = new Map();
  const resolve = (from, spec) => {
    const base = normalize(join(dirname(from), spec));
    const tries = [base, ...SOURCE_EXTENSIONS.map((e) => base + e)];
    if (/\.(js|mjs|jsx)$/.test(base))
      tries.push(base.replace(/\.m?jsx?$/, ".ts"), base.replace(/\.m?jsx?$/, ".tsx"));
    tries.push(...SOURCE_EXTENSIONS.map((e) => `${base}/index${e}`));
    return tries.find((t) => files.has(t));
  };
  const importRe = /(?:\bfrom\s*|\bimport\s*\(?\s*|new URL\(\s*)["'](\.{1,2}\/[^"']+)["']/g;
  for (const file of files) {
    if (!SOURCE_EXTENSIONS.some((e) => file.endsWith(e))) continue;
    const text = readFileSync(join(root, file), "utf8");
    for (const [, spec] of text.matchAll(importRe)) {
      const target = resolve(file, spec.split("?")[0]);
      if (!target) continue;
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target).add(file);
    }
  }
  return importers;
}

const specPath = (name) => `e2e/${name}.spec.ts`;
const specName = (path) => path.match(/^e2e\/(.+)\.spec\.ts$/)?.[1];

function allSpecs() {
  return readdirSync(join(root, "e2e"))
    .map((f) => f.match(/^(.+)\.spec\.ts$/)?.[1])
    .filter(Boolean)
    .sort();
}

/** The choice for a list of changed files: `{all: true, why}` or `{specs, why}`. */
export function pick(changed) {
  const runsAll = matcher(RUN_ALL);
  const needsNone = matcher(NO_BROWSER_TESTS);
  const areaMatchers = Object.entries(AREAS).map(([name, globs]) => [name, matcher(globs)]);
  const specs = new Set();
  const why = [];
  let importers;
  let appChanged = false;

  for (const file of changed) {
    if (needsNone(file)) continue;
    if (runsAll(file)) return { all: true, why: [`${file} is used by every test`] };
    const own = specName(file);
    if (own) {
      specs.add(own);
      continue;
    }
    if (SAMPLE_FOLDERS.some((f) => file.startsWith(f))) {
      const name = file.split("/").pop();
      for (const spec of allSpecs()) {
        if (readFileSync(join(root, specPath(spec)), "utf8").includes(name)) {
          specs.add(spec);
          why.push(`${file} → ${spec}`);
        }
      }
      continue;
    }
    if (!SOURCE_FOLDERS.some((f) => file.startsWith(`${f}/`))) {
      return { all: true, why: [`${file} isn't in e2e/areas.mjs`] };
    }
    if (file.startsWith("app/")) appChanged = true;
    importers ??= importersByFile();
    // Up through the files that import it, to the nearest ones a test covers: the tests of the
    // screens it is part of. Going further would reach the app's frame, and from it every test.
    const found = new Set();
    const seen = new Set([file]);
    const queue = [file];
    while (queue.length) {
      const path = queue.shift();
      const covering = areaMatchers.filter(([, matches]) => matches(path)).map(([name]) => name);
      const s = specName(path);
      if (s) covering.push(s);
      if (covering.length) {
        for (const name of covering) found.add(name);
        continue;
      }
      for (const by of importers.get(path) ?? []) {
        if (!seen.has(by)) {
          seen.add(by);
          queue.push(by);
        }
      }
    }
    if (found.size === 0) return { all: true, why: [`${file} reaches no test in e2e/areas.mjs`] };
    for (const s of found) specs.add(s);
    why.push(`${file} → ${[...found].sort().join(", ")}`);
  }

  for (const s of ALWAYS) specs.add(s);
  if (appChanged) for (const s of ON_ANY_APP_CHANGE) specs.add(s);
  const existing = new Set(allSpecs());
  const chosen = [...specs].filter((s) => existing.has(s)).sort();
  if (chosen.length >= existing.size) return { all: true, why: ["the change reaches every test"] };
  return { specs: chosen, why };
}

/** How many tests the chosen files hold, counting the phone's runs (playwright.config.ts). */
function countTests(specs) {
  const config = readFileSync(join(root, "playwright.config.ts"), "utf8");
  const phoneList = config.match(/PHONE_TESTS = \[([\s\S]*?)\]/)?.[1] ?? "";
  const phone = new Set([...phoneList.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
  let total = 0;
  for (const s of specs) {
    const text = readFileSync(join(root, specPath(s)), "utf8");
    const n = (text.match(/^\s*test(\.only)?\(/gm) ?? []).length;
    total += phone.has(s) ? n * 2 : n;
  }
  return total;
}

function main() {
  const args = process.argv.slice(2);
  let choice;
  if (args[0] === "--all" || args.length === 0) {
    choice = { all: true, why: ["every test was asked for"] };
  } else {
    let changed;
    try {
      changed = execFileSync("git", ["diff", "--name-only", args[0], args[1] ?? "HEAD"], {
        cwd: root,
        encoding: "utf8",
      })
        .split("\n")
        .filter(Boolean);
    } catch {
      changed = null;
    }
    choice = changed ? pick(changed) : { all: true, why: ["the change couldn't be compared"] };
  }
  const specs = choice.all ? allSpecs() : choice.specs;
  const tests = countTests(specs);
  const total = Math.min(MAX_MACHINES, Math.max(1, Math.ceil(tests / TESTS_PER_MACHINE)));
  const files = choice.all ? "" : specs.map(specPath).join(" ");
  const shards = JSON.stringify(Array.from({ length: total }, (_, i) => i + 1));

  const heading = choice.all
    ? `Browser tests: all (${tests} runs, ${total} machines)`
    : `Browser tests: ${specs.length} of ${allSpecs().length} files (${tests} runs, ${total} machines)`;
  const lines = [heading, ...choice.why.map((w) => `- ${w}`)];
  if (!choice.all) lines.push("", specs.join(", "));
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `files=${files}\nshards=${shards}\ntotal=${total}\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### ${heading}\n\n${choice.why.map((w) => `- ${w}`).join("\n")}\n\n${choice.all ? "" : specs.join(", ")}\n`,
    );
  }
}

if (relative(process.argv[1] ?? "", new URL(import.meta.url).pathname) === "") main();
