// How long the checks take, from GitHub's own records (owner's goal 2026-12-05: about 5 minutes
// from push to live). Needs the gh command, signed in.
//
//   node scripts/ci-times.mjs [days]   (default 7)
//
// Prints, for the period: how long a pull request waits for its checks, how long main takes to go
// live after a merge, how long the full browser run takes, and each job's typical time, slowest
// first, so it's clear what grew. Exits with 2 when the typical push-to-live time is over the
// goal, so a scheduled check can tell.
import { execFileSync } from "node:child_process";

const GOAL_MINUTES = 5;
const days = Number(process.argv[2] ?? 7);
const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
// The repository from git's own remote (its last two parts, such as terrastak/fennl).
const repo = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" })
  .trim()
  .replace(/\.git$/, "")
  .split(/[/:]/)
  .slice(-2)
  .join("/");

const api = (path) =>
  JSON.parse(
    execFileSync("gh", ["api", path], {
      encoding: "utf8",
      maxBuffer: 64e6,
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
const minutes = (from, to) => (new Date(to) - new Date(from)) / 60_000;
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const show = (m) =>
  m == null ? "–" : `${Math.floor(m)}:${String(Math.round((m % 1) * 60)).padStart(2, "0")}`;

function runs(workflow, event) {
  const out = [];
  for (let page = 1; page <= 5; page++) {
    let res;
    try {
      res = api(
        `repos/${repo}/actions/workflows/${workflow}/runs?event=${event}&status=success&created=>=${since}&per_page=100&page=${page}`,
      );
    } catch {
      break; // A workflow not on GitHub yet has no runs.
    }
    out.push(...res.workflow_runs);
    if (res.workflow_runs.length < 100) break;
  }
  return out;
}
const jobsOf = (run) => api(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`).jobs;

const jobTimes = new Map();
const noteJobs = (jobs) => {
  for (const job of jobs) {
    if (job.conclusion !== "success" || !job.started_at) continue;
    // Matrix jobs share one line: "browser / browser (3)" becomes "browser / browser (n)".
    const name = job.name.replace(/\(\d+(, .*)?\)$/, "(n)");
    if (!jobTimes.has(name)) jobTimes.set(name, []);
    jobTimes.get(name).push(minutes(job.started_at, job.completed_at));
  }
};

// A pull request's wait: from the run starting to its "check" job passing.
const prWaits = [];
for (const run of runs("ci.yml", "pull_request")) {
  const jobs = jobsOf(run);
  noteJobs(jobs);
  const check = jobs.find((j) => j.name === "check");
  const ranTests = jobs.some((j) => j.name.startsWith("unit") && j.conclusion === "success");
  if (check?.completed_at && ranTests)
    prWaits.push(minutes(run.run_started_at, check.completed_at));
}

// Going live: from the merge's run starting to the deploy finishing.
const liveWaits = [];
for (const run of runs("ci.yml", "push")) {
  const jobs = jobsOf(run);
  noteJobs(jobs);
  const deploy = jobs.find((j) => j.name === "deploy" && j.conclusion === "success");
  if (deploy) liveWaits.push(minutes(run.run_started_at, deploy.completed_at));
}

const fullRuns = runs("browser-full.yml", "push").map((r) => {
  noteJobs(jobsOf(r));
  return minutes(r.run_started_at, r.updated_at);
});

const pr = median(prWaits);
const live = median(liveWaits);
const total = pr == null || live == null ? null : pr + live;
console.log(
  `Checks since ${since} (${repo}); goal: about ${GOAL_MINUTES} minutes from push to live\n`,
);
console.log(
  `Pull request checks   typical ${show(pr)}  slowest ${show(Math.max(...prWaits, 0))}  (${prWaits.length} runs)`,
);
console.log(
  `Live after merging    typical ${show(live)}  slowest ${show(Math.max(...liveWaits, 0))}  (${liveWaits.length} runs)`,
);
console.log(
  `Push to live          typical ${show(total)}${total > GOAL_MINUTES ? "  OVER THE GOAL" : ""}`,
);
console.log(
  `Full browser tests    typical ${show(median(fullRuns))}  (${fullRuns.length} runs, alongside going live)\n`,
);
console.log("Each job, typical time (slowest first):");
for (const [name, xs] of [...jobTimes].sort((a, b) => median(b[1]) - median(a[1]))) {
  console.log(`  ${show(median(xs)).padStart(5)}  ${name}  (${xs.length})`);
}
if (total > GOAL_MINUTES) process.exitCode = 2;
