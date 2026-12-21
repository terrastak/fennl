import type { AdminAiSettings } from "../../shared/adminAi";
import { SECOND_LOOK_DEFAULTS, type SecondLookRules } from "../../shared/aiAnswer";
import type { Database } from "../db/client";
import { recordProblem } from "../problems/record";
import { readText, type TextSettingKey } from "../settings/settings";
import { AnthropicProvider } from "./anthropic";
import { FakeProvider } from "./fake";
import { DEFAULT_MODELS } from "./models";
import type { AiProvider } from "./provider";

// How Fennl reads with the AI (phase E7): which provider, which models, and the money limits.
// The provider comes from the Worker's configuration (AI_PROVIDER, and the vendor's key as a
// secret); the models and limits are app settings the admin console changes without a deploy.
// Model names appear only in worker/ai/ (CLAUDE.md, "AI import").

export { DEFAULT_MODELS, MAX_OUTPUT_TOKENS, effortFor } from "./models";

/** Fennl-wide monthly money limits, in cents (decided 2026-10-12: $50 alert, $150 pause). */
export const DEFAULT_ALERT_CENTS = 5_000;
export const DEFAULT_PAUSE_CENTS = 15_000;

export interface AiConfig {
  provider: AiProvider;
  models: string[];
  /** The automatic second look is on (decided 2026-10-21: on unless turned off). */
  secondLook: boolean;
  rules: SecondLookRules;
  /** Email the owner when this month's estimated cost reaches this (millionths of a dollar). */
  alertMicroUsd: number;
  /** Pause AI imports for everyone at this. */
  pauseMicroUsd: number;
}

/** The provider this Worker is set up for, or null when it has none (no key). */
export function aiProvider(env: Env): AiProvider | null {
  if (env.AI_PROVIDER === "fake") return new FakeProvider();
  if (!env.ANTHROPIC_API_KEY) return null;
  return new AnthropicProvider(env.ANTHROPIC_API_KEY);
}

/** A list of models as typed in the admin console: names the provider knows, at least one. */
export function parseModels(text: string, knows: (model: string) => boolean): string[] | null {
  const models = text
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  if (models.length === 0 || models.length > 4) return null;
  if (new Set(models).size !== models.length) return null;
  return models.every((m) => /^[a-z0-9.-]{1,80}$/.test(m) && knows(m)) ? models : null;
}

async function number(db: Database, key: TextSettingKey, fallback: number): Promise<number> {
  const text = await readText(db, key);
  const n = text === null ? NaN : Number(text);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** The admin console's settings for AI reading, with defaults for any not set. */
export async function aiSettings(
  db: Database,
  knows: (model: string) => boolean,
): Promise<AdminAiSettings> {
  const stored = await readText(db, "ai_models");
  return {
    alertCents: await number(db, "ai_alert_cents_per_month", DEFAULT_ALERT_CENTS),
    pauseCents: await number(db, "ai_pause_cents_per_month", DEFAULT_PAUSE_CENTS),
    models: (stored && parseModels(stored, knows)) || DEFAULT_MODELS,
    // On unless turned off (owner's choice 2026-10-21, with the second look narrowed to amounts).
    secondLook: (await readText(db, "ai_second_look")) !== "off",
    missingAmounts: await number(
      db,
      "ai_second_look_missing_amounts",
      SECOND_LOOK_DEFAULTS.missingAmounts,
    ),
    oddAmount: await number(db, "ai_second_look_odd_amount", SECOND_LOOK_DEFAULTS.oddAmount),
  };
}

/**
 * The safety net for a retired model (U68): a read on a model the AI company no longer has is
 * tried again on Fennl's own default for the same place in the list (the cheaper or the stronger
 * model), and `onGone` is told, once a read, so the owner hears of it. Only when the default is a
 * different model; a default that's gone too fails as any other read.
 */
export function withFallback(
  provider: AiProvider,
  models: readonly string[],
  onGone: (model: string, fallback: string) => Promise<void>,
): AiProvider {
  const fallbackFor = (model: string): string | null => {
    const at = models.indexOf(model);
    const fallback =
      DEFAULT_MODELS[at >= 0 ? Math.min(at, DEFAULT_MODELS.length - 1) : DEFAULT_MODELS.length - 1];
    return fallback && fallback !== model && provider.knows(fallback) ? fallback : null;
  };
  return {
    name: provider.name,
    knows: (model) => provider.knows(model),
    costMicroUsd: (model, tokens) => provider.costMicroUsd(model, tokens),
    ...(provider.models ? { models: provider.models.bind(provider) } : {}),
    async read(request) {
      const result = await provider.read(request);
      if (result.ok || result.problem !== "model_gone") return result;
      const fallback = fallbackFor(request.model);
      if (!fallback) return result;
      await onGone(request.model, fallback).catch((error: unknown) => {
        console.error("Couldn't record a retired model", error);
      });
      return provider.read({ ...request, model: fallback });
    },
  };
}

/** Everything a read needs to know, or null when AI reading isn't set up on this Worker. */
export async function aiConfig(env: Env, db: Database): Promise<AiConfig | null> {
  const plain = aiProvider(env);
  if (!plain) return null;
  const settings = await aiSettings(db, (m) => plain.knows(m));
  const provider = withFallback(plain, settings.models, async (model, fallback) => {
    await recordProblem(db, {
      source: "models",
      key: `models-gone-${model}`,
      title: `An AI model Fennl uses stopped answering: ${model}`,
      place: "The AI company",
      detail: `The AI company answered that it doesn't have ${model}, so Fennl read with its own default, ${fallback}, instead. Choose a current model in the admin console's AI imports.`,
    });
  });
  return {
    provider,
    models: settings.models,
    secondLook: settings.secondLook,
    rules: { missingAmounts: settings.missingAmounts, oddAmount: settings.oddAmount },
    alertMicroUsd: settings.alertCents * 10_000,
    pauseMicroUsd: settings.pauseCents * 10_000,
  };
}
