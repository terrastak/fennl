// Picks the browser tests a change needs (owner's choice 2026-12-05: pull request checks under
// 5 minutes; every browser test still runs on main after each merge). Reads the changed files
// from git, follows the imports to find every screen a change can reach, and matches them against
// e2e/areas.mjs. Anything it can't place runs every test.
//
//   node scripts/pick-e2e.mjs <base commit> [<head commit>]   (prints the choice)
//   node scripts/pick-e2e.mjs --all                           (every test, for main)
//   node scripts/pick-e2e.mjs --group <n>/<total> [files]     (the files machine n of total runs)
//
// In GitHub Actions it also writes `files` (the test files, empty for all), `shards` (a JSON list
// of machine numbers) and `total` to $GITHUB_OUTPUT, and why to the run's summary page.
//
// Machines get files by how long they took (e2e/durations.json, measured on CI's machines; owner's
// request 2026-12-07: every check in under 5 minutes, as much side by side as possible): the
// longest first, each to the machine that would finish soonest, so they all finish together.
// Every machine works the same split out for itself (--group), so nothing is handed between them.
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

/** Browsers each machine runs at once (playwright.config.ts). */
const WORKERS = 4;
/**
 * Seconds of tests a machine aims for. Each also spends about 50 seconds getting ready (the
 * browser's system libraries, building the app), so a machine's whole job is about 2 minutes.
 */
const SECONDS_PER_MACHINE = 75;
/**
 * At most this many machines: every test on main after a merge, or a pull request's. GitHub's
 * free plan runs 20 jobs at once; the deploy and a pull request's other checks need the rest.
 */
const MAX_MACHINES = 14;
const MAX_PULL_REQUEST_MACHINES = 11;
/** A test file not measured yet: this many seconds a test (about the average, 2026-12-07). */
const UNMEASURED_TEST_SECONDS = 8;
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

/** e2e/durations.json: each file's seconds of tests (both projects), and of its speed checks. */
function durations() {
  try {
    const data = JSON.parse(readFileSync(join(root, "e2e/durations.json"), "utf8"));
    return { files: data.files ?? {}, alone: data.alone ?? {}, lines: data.lines ?? {} };
  } catch {
    return { files: {}, alone: {}, lines: {} };
  }
}

/**
 * The lines a file's tests start on (`test(` at the start of a line), to check its times by line
 * still fit it: shared out by stale lines, a test could run on no machine.
 */
const testLines = (spec) =>
  readFileSync(join(root, specPath(spec)), "utf8")
    .split("\n")
    .flatMap((text, i) => (/^\s*test(\.only)?\(/.test(text) ? [String(i + 1)] : []));

/** A file whose tests run one after another, on one browser (it says mode "default" or "serial"). */
const inOrder = (spec) =>
  /describe\.configure\(\s*\{\s*mode:\s*["'](default|serial)["']/.test(
    readFileSync(join(root, specPath(spec)), "utf8"),
  );

/** How many machines the chosen files need, and which files each runs. */
export function split(specs, all, times = durations()) {
  const seconds = (s) => times.files[s] ?? countTests([s]) * UNMEASURED_TEST_SECONDS;
  const work = specs.reduce((sum, s) => sum + seconds(s), 0);
  const most = Math.min(all ? MAX_MACHINES : MAX_PULL_REQUEST_MACHINES, specs.length);
  const total = all
    ? most
    : Math.max(1, Math.min(most, Math.ceil(work / WORKERS / SECONDS_PER_MACHINE)));
  // Machine 1 also runs the speed checks, alone, after its other tests.
  const alone = specs.reduce((sum, s) => sum + (times.alone[s] ?? 0), 0);
  const machines = Array.from({ length: total }, (_, i) => ({
    files: [],
    work: i === 0 ? alone * WORKERS : 0,
    longest: 0,
  }));
  const finish = (m, w, ordered) =>
    Math.max((m.work + w) / WORKERS, ordered ? Math.max(m.longest, w) : m.longest);
  // A file longer than about half a machine's share, whose tests may run apart, is shared out by
  // its tests (the line each starts on: Playwright runs `file.spec.ts:390` alone).
  const share = (work / WORKERS / total) * WORKERS * 0.5;
  const items = specs
    .flatMap((s) => {
      const byLine = times.lines?.[s];
      const ordered = inOrder(s);
      const fits =
        byLine &&
        testLines(s).join(",") ===
          Object.keys(byLine)
            .sort((a, b) => Number(a) - Number(b))
            .join(",");
      if (!fits || ordered || seconds(s) <= share) return [{ s, w: seconds(s), ordered }];
      return Object.entries(byLine).map(([line, w]) => ({ s: `${s}:${line}`, w, ordered: false }));
    })
    .sort((a, b) => b.w - a.w || a.s.localeCompare(b.s));
  for (const item of items) {
    let best = machines[0];
    for (const m of machines) {
      if (finish(m, item.w, item.ordered) < finish(best, item.w, item.ordered)) best = m;
    }
    best.files.push(item.s);
    best.work += item.w;
    if (item.ordered) best.longest = Math.max(best.longest, item.w);
  }
  return {
    total,
    groups: machines.map((m) =>
      m.files.sort((a, b) => a.localeCompare(b, "en", { numeric: true })),
    ),
    seconds: machines.map((m) => Math.round(finish(m, 0, false))),
  };
}

function main() {
  const args = process.argv.slice(2);
  // One machine's files: `--group 3/14`, then the chosen files (none: every test).
  if (args[0] === "--group") {
    const [n, of] = (args[1] ?? "").split("/").map(Number);
    const chosen = args.slice(2).map(specName).filter(Boolean);
    const specs = chosen.length > 0 ? chosen : allSpecs();
    const { groups } = split(specs, chosen.length === 0, durations());
    if (groups.length !== of) {
      console.error(`Planned ${groups.length} machines, the run has ${of}.`);
    }
    // Machines past the plan (or a split that couldn't be followed) run nothing.
    const path = (item) => {
      const [spec, line] = item.split(":");
      return line ? `${specPath(spec)}:${line}` : specPath(spec);
    };
    console.log((groups[n - 1] ?? []).map(path).join(" "));
    return;
  }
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
  const { total, seconds } = split(specs, !!choice.all);
  const files = choice.all ? "" : specs.map(specPath).join(" ");
  const shards = JSON.stringify(Array.from({ length: total }, (_, i) => i + 1));

  const heading = choice.all
    ? `Browser tests: all (${tests} runs, ${total} machines)`
    : `Browser tests: ${specs.length} of ${allSpecs().length} files (${tests} runs, ${total} machines)`;
  const lines = [heading, ...choice.why.map((w) => `- ${w}`)];
  lines.push(`- about ${Math.max(...seconds)} s of tests on the busiest machine`);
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
