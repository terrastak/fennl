import { modelNews, newsProblem } from "../../shared/aiModels";
import type { Database } from "../db/client";
import { recordProblem } from "../problems/record";
import { readText, writeText } from "../settings/settings";
import { aiProvider, aiSettings } from "./config";

// The weekly look at the AI company's models (U68, owner's request 2026-12-21): from the hourly
// job, once a week, the company's own list compared with the models Fennl reads with
// (shared/aiModels.ts). What it finds goes to Records › Problems as "AI models", emailed to the
// owner: a newer model once, a model Fennl uses being retired every week until it's switched.

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** Checks once a week; the number of findings, or null when it didn't check. */
export async function checkAiModels(
  db: Database,
  env: Env,
  now = Date.now(),
): Promise<number | null> {
  const provider = aiProvider(env);
  if (!provider?.models) return null;
  const last = Number((await readText(db, "ai_models_checked_at")) ?? 0);
  if (now - last < WEEK) return null;
  const knows = (model: string) => provider.knows(model);
  const settings = await aiSettings(db, knows);
  const listed = await provider.models();
  const news = modelNews(settings.models, listed, knows);
  for (const item of news) {
    const problem = newsProblem(item);
    // A newer model is told once; a retirement keeps coming back until it's dealt with.
    if (item.kind === "newer" && (await alreadyTold(db, problem.key))) continue;
    await recordProblem(
      db,
      {
        source: "models",
        key: problem.key,
        title: problem.title,
        place: "The AI company",
        detail: problem.detail,
      },
      now,
    );
  }
  await writeText(db, "ai_models_checked_at", String(now), null);
  return news.length;
}

async function alreadyTold(db: Database, key: string): Promise<boolean> {
  const row = await db.$client
    .prepare(`select 1 from problem where fingerprint = ?1`)
    .bind(key)
    .first();
  return row !== null;
}
