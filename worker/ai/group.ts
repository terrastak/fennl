import {
  PHOTO_GROUPS_SCHEMA,
  photoGroups,
  type PhotoGroupResponse,
} from "../../shared/photoGroups";
import type { AiCaller } from "./read";
import { aiConfig } from "./config";
import { GROUP_INSTRUCTION, GROUP_OUTPUT_TOKENS, GROUP_SYSTEM } from "./prompt";
import { NO_TOKENS, type AiPart, type AiProblem, type AiResult } from "./provider";
import { checkSpending, finishCall, reserveCall } from "./usage";

// Grouping photos dropped together into recipes (U55 part 2, owner's choice 2026-12-08): one quick
// look by the cheapest model at small copies of them, saying which belong to the same recipe and
// whether it's sure. Metered like any AI call ("group") but not an import, as finding a PDF's
// recipes isn't: each recipe read afterwards is.

export type GroupProblem = "import_not_included" | "monthly_limit" | "paused" | "unavailable";

export async function groupPhotos(
  caller: AiCaller,
  parts: AiPart[],
): Promise<{ ok: true; answer: PhotoGroupResponse } | { ok: false; problem: GroupProblem }> {
  if (!caller.plan.import_ai_enabled) return { ok: false, problem: "import_not_included" };
  const config = await aiConfig(caller.env, caller.db);
  const model = config?.models[0];
  if (!config || !model) return { ok: false, problem: "unavailable" };
  const reserved = await reserveCall(
    caller.db,
    {
      householdId: caller.householdId,
      userId: caller.userId,
      importJobId: null,
      purpose: "group",
      provider: config.provider.name,
      model,
    },
    {
      maxImports: caller.plan.ai_imports_per_month,
      maxCostMicroUsd:
        caller.plan.ai_cost_cents_per_month === null
          ? null
          : caller.plan.ai_cost_cents_per_month * 10_000,
    },
    config.pauseMicroUsd,
  );
  if (!reserved.ok) return { ok: false, problem: reserved.refusal };

  const result: AiResult = await config.provider
    .read({
      model,
      system: GROUP_SYSTEM,
      parts,
      instruction: GROUP_INSTRUCTION,
      schema: PHOTO_GROUPS_SCHEMA as unknown as Record<string, unknown>,
      effort: "low",
      maxOutputTokens: GROUP_OUTPUT_TOKENS,
    })
    .catch((error: unknown) => ({
      ok: false as const,
      problem: "failed" as const,
      tokens: NO_TOKENS,
      detail: String(error).slice(0, 500),
    }));
  const count = parts.filter((p) => p.kind === "image").length;
  const answer = result.ok ? photoGroups(result.output, count) : null;
  const outcome: { ok: true } | { ok: false; problem: AiProblem } = !result.ok
    ? { ok: false, problem: result.problem }
    : answer
      ? { ok: true }
      : { ok: false, problem: "bad_output" };
  await finishCall(
    caller.db,
    reserved.id,
    outcome,
    result.tokens,
    config.provider.costMicroUsd(model, result.tokens),
  );
  await checkSpending(caller.env, caller.db, config);
  return answer ? { ok: true, answer } : { ok: false, problem: "unavailable" };
}
