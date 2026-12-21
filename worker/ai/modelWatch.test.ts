import { env } from "cloudflare:test";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { database } from "../db/client";
import { writeText } from "../settings/settings";
import { setUpDatabase } from "../test/visitor";
import { aiConfig } from "./config";
import { fakeAi } from "./fake";
import { checkAiModels } from "./modelWatch";
import { NO_TOKENS, type AiModelInfo } from "./provider";

// U68 (owner's request 2026-12-21): the weekly look at the AI company's models, and the safety
// net when a model Fennl uses has been retired.

const db = () => database(env.DB);
const DAY = 24 * 60 * 60 * 1000;

const model = (over: Partial<AiModelInfo> & { id: string }): AiModelInfo => ({
  name: over.id,
  line: "opus",
  releasedAt: "2026-09-22T00:00:00Z",
  lifecycle: "active",
  retiresAt: null,
  ...over,
});

const problems = async () =>
  (
    await db()
      .$client.prepare(
        `select fingerprint, source, count from problem where source = 'models' order by fingerprint`,
      )
      .all<{ fingerprint: string; source: string; count: number }>()
  ).results;

beforeAll(async () => {
  await setUpDatabase();
});

afterEach(async () => {
  fakeAi.reset();
  await writeText(db(), "ai_models", "claude-haiku-5-5, claude-opus-5-5", null);
});

describe("the AI company's models", () => {
  it("tells of a newer model once, and of a retiring one every week", async () => {
    await writeText(db(), "ai_models", "claude-haiku-5-5, claude-opus-5-5", null);
    fakeAi.models = [
      model({ id: "claude-opus-5-6", name: "Claude Opus 5.6", releasedAt: "2026-12-15T00:00:00Z" }),
      model({
        id: "claude-opus-5-5",
        name: "Claude Opus 5.5",
        lifecycle: "deprecated",
        retiresAt: "2027-09-22T00:00:00Z",
      }),
      model({ id: "claude-haiku-5-5", line: "haiku" }),
    ];
    const now = Date.parse("2027-03-01T03:00:00Z");
    expect(await checkAiModels(db(), env, now)).toBe(2);
    expect(await problems()).toEqual([
      { fingerprint: "models-newer-claude-opus-5-6", source: "models", count: 1 },
      { fingerprint: "models-retiring-claude-opus-5-5", source: "models", count: 1 },
    ]);
    // Once a week.
    expect(await checkAiModels(db(), env, now + 60 * 60 * 1000)).toBeNull();
    expect(await checkAiModels(db(), env, now + 8 * DAY)).toBe(2);
    expect(await problems()).toEqual([
      { fingerprint: "models-newer-claude-opus-5-6", source: "models", count: 1 },
      { fingerprint: "models-retiring-claude-opus-5-5", source: "models", count: 2 },
    ]);
  });

  it("reads with Fennl's default when a model it uses has been retired, and says so", async () => {
    await writeText(db(), "ai_models", "claude-haiku-5-5, claude-opus-5-6", null);
    fakeAi.byModel({
      "claude-opus-5-6": { ok: false, problem: "model_gone", tokens: NO_TOKENS, detail: "404" },
    });
    const config = await aiConfig(env, db());
    const result = await config!.provider.read({
      model: "claude-opus-5-6",
      system: "Read it.",
      parts: [{ kind: "text", text: "1 cup flour", label: "Recipe" }],
      instruction: "Answer.",
      schema: {},
      effort: "high",
      maxOutputTokens: 1000,
    });
    expect(result.ok).toBe(true);
    expect(fakeAi.requests.map((r) => r.model)).toEqual(["claude-opus-5-6", "claude-opus-5-5"]);
    expect((await problems()).map((p) => p.fingerprint)).toContain("models-gone-claude-opus-5-6");
  });
});
