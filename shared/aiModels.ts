// Keeping up with the AI company's models (U68, owner's request 2026-12-21): once a week Fennl
// reads the company's own list of models and tells the owner (Records › Problems, emailed) when a
// newer model of a line Fennl uses comes out, or when one Fennl uses is to be retired. Switching
// stays the owner's: measured on the test set first, then changed in the admin console's
// AI imports. Pure, so it's tested without the company.

/** A model's name for people: "claude-opus-5-6" is "Claude Opus 5.6"; anything else as it is. */
export function modelLabel(id: string): string {
  const m = /^claude-([a-z])([a-z]*)-(\d+)-(\d+)$/.exec(id);
  return m ? `Claude ${(m[1] ?? "").toUpperCase()}${m[2]} ${m[3]}.${m[4]}` : id;
}

/** A model as the company's list describes it (the provider layer's AiModelInfo). */
export interface ModelEntry {
  id: string;
  name: string;
  line: string | null;
  releasedAt: string | null;
  lifecycle: "active" | "deprecated" | "retired";
  retiresAt: string | null;
}

export type ModelNews =
  /** A newer model of a line Fennl uses (an Opus newer than the Opus Fennl reads with). */
  | { kind: "newer"; model: ModelEntry; replaces: string; known: boolean }
  /** A model Fennl uses is to be retired, or already is. */
  | { kind: "retiring"; model: ModelEntry }
  /** A model Fennl uses isn't on the company's list at all. */
  | { kind: "missing"; id: string };

/**
 * What's new for the models Fennl reads with (`inUse`, the admin console's list), from the
 * company's list. `knows`: whether Fennl already has the model's prices, so it can be chosen.
 */
export function modelNews(
  inUse: readonly string[],
  listed: readonly ModelEntry[],
  knows: (id: string) => boolean,
): ModelNews[] {
  const news: ModelNews[] = [];
  const byId = new Map(listed.map((m) => [m.id, m]));
  const reported = new Set<string>();
  for (const id of inUse) {
    const current = byId.get(id);
    if (!current) {
      news.push({ kind: "missing", id });
      continue;
    }
    if (current.lifecycle !== "active" || current.retiresAt) {
      news.push({ kind: "retiring", model: current });
    }
    if (!current.line || !current.releasedAt) continue;
    const since = Date.parse(current.releasedAt);
    for (const model of listed) {
      if (model.id === id || reported.has(model.id)) continue;
      if (model.line !== current.line || model.lifecycle !== "active" || !model.releasedAt) {
        continue;
      }
      if (Date.parse(model.releasedAt) <= since) continue;
      // Newer than a model another line's entry already uses (Opus 5.6 while using 5.6) isn't news.
      if (inUse.includes(model.id)) continue;
      reported.add(model.id);
      news.push({ kind: "newer", model, replaces: id, known: knows(model.id) });
    }
  }
  return news;
}

const day = (iso: string) => iso.slice(0, 10);

/** The problem each piece of news is recorded as: one kind per model, so each is told once. */
export function newsProblem(news: ModelNews): { key: string; title: string; detail: string } {
  switch (news.kind) {
    case "newer":
      return {
        key: `models-newer-${news.model.id}`,
        title: `A newer AI model is out: ${news.model.name}`,
        detail: [
          `${news.model.name} (${news.model.id}) came out${news.model.releasedAt ? ` on ${day(news.model.releasedAt)}` : ""}, newer than ${news.replaces}, which Fennl reads with.`,
          news.known
            ? "Fennl knows its prices: measure it on the test set (Actions › AI model comparison), then switch in the admin console's AI imports if it reads better."
            : "Fennl doesn't know its prices yet, so it can't be chosen: ask Claude to add it and measure it on the test set.",
        ].join(" "),
      };
    case "retiring":
      return {
        key: `models-retiring-${news.model.id}`,
        title: `An AI model Fennl uses is being retired: ${news.model.name}`,
        detail: `${news.model.name} (${news.model.id}) is ${news.model.lifecycle}${news.model.retiresAt ? `, retiring on ${day(news.model.retiresAt)}` : ""}. Switch to a newer model in the admin console's AI imports before then; until you do, Fennl falls back to its own default model once this one stops answering.`,
      };
    case "missing":
      return {
        key: `models-missing-${news.id}`,
        title: `An AI model Fennl uses isn't listed any more: ${news.id}`,
        detail: `The AI company's list of models doesn't have ${news.id}, which Fennl reads with. Fennl falls back to its own default model while it doesn't answer; switch in the admin console's AI imports.`,
      };
  }
}
