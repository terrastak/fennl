import { describe, expect, it } from "vitest";
import { modelLabel, modelNews, newsProblem, type ModelEntry } from "./aiModels";

const model = (over: Partial<ModelEntry> & { id: string }): ModelEntry => ({
  name: over.id,
  line: "opus",
  releasedAt: "2026-09-01T00:00:00Z",
  lifecycle: "active",
  retiresAt: null,
  ...over,
});

const LISTED = [
  model({ id: "claude-opus-5-6", name: "Claude Opus 5.6", releasedAt: "2026-12-15T00:00:00Z" }),
  model({ id: "claude-sonnet-5-6", line: "sonnet", releasedAt: "2026-12-15T00:00:00Z" }),
  model({ id: "claude-opus-5-5", name: "Claude Opus 5.5", releasedAt: "2026-09-22T00:00:00Z" }),
  model({ id: "claude-haiku-5-5", line: "haiku", releasedAt: "2026-10-07T00:00:00Z" }),
  model({ id: "claude-opus-4-5", releasedAt: "2025-11-01T00:00:00Z", lifecycle: "deprecated" }),
];

describe("news of the AI company's models", () => {
  it("tells of a newer model in a line Fennl uses, not of other lines", () => {
    const news = modelNews(["claude-haiku-5-5", "claude-opus-5-5"], LISTED, () => true);
    expect(news).toEqual([
      { kind: "newer", model: LISTED[0], replaces: "claude-opus-5-5", known: true },
    ]);
    expect(newsProblem(news[0]!)).toMatchObject({
      key: "models-newer-claude-opus-5-6",
      title: "A newer AI model is out: Claude Opus 5.6",
    });
  });

  it("is quiet once Fennl uses the newest", () => {
    expect(modelNews(["claude-haiku-5-5", "claude-opus-5-6"], LISTED, () => true)).toEqual([]);
  });

  it("tells of a model Fennl uses being retired, or gone from the list", () => {
    const retiring = LISTED.map((m) =>
      m.id === "claude-opus-5-6"
        ? { ...m, lifecycle: "deprecated" as const, retiresAt: "2027-12-21T00:00:00Z" }
        : m,
    );
    const news = modelNews(
      ["claude-haiku-5-5", "claude-opus-5-6", "claude-x"],
      retiring,
      () => true,
    );
    expect(news.map((n) => n.kind)).toEqual(["retiring", "missing"]);
    expect(newsProblem(news[0]!).detail).toContain("retiring on 2027-12-21");
  });

  it("says when Fennl doesn't know a newer model's prices yet", () => {
    const news = modelNews(["claude-opus-5-5"], LISTED, (id) => id !== "claude-opus-5-6");
    expect(newsProblem(news[0]!).detail).toContain("doesn't know its prices yet");
  });
});

describe("modelLabel", () => {
  it("names a model for people", () => {
    expect(modelLabel("claude-opus-5-6")).toBe("Claude Opus 5.6");
    expect(modelLabel("claude-haiku-5-5")).toBe("Claude Haiku 5.5");
    expect(modelLabel("some-other-model")).toBe("some-other-model");
  });
});
