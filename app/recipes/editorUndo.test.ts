import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Undo and Redo clicked quickly, while the draft is still being kept (owner's report 2026-12-07:
// clicks were missed while the editor said "Saving draft"): every click takes one step.
import { EditorSession, type SavedState } from "./editorSession";
import { emptyRecipeContent } from "../../shared/recipe";

const ID = "11111111-1111-4111-8111-111111111111";
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setUp(keepMs: number) {
  let clock = 1_700_000_000_000;
  const saved: SavedState = {
    content: { ...emptyRecipeContent(), title: "Stew", directions: [] },
    photos: [],
    categories: [],
  };
  const session = new EditorSession({
    id: ID,
    initial: null,
    delayMs: 1000,
    now: () => (clock += 1000),
    draft: {
      saved,
      existing: null,
      keep: () => new Promise((resolve) => setTimeout(() => resolve(), keepMs)),
    },
  });
  return session;
}

describe("rapid undo", () => {
  it("every click undoes one step, however fast", async () => {
    const session = setUp(300);
    for (const text of ["a", "a\nb", "a\nb\nc", "a\nb\nc\nd"]) {
      session.setBox("directions", text);
      await vi.advanceTimersByTimeAsync(1500);
    }
    expect(session.getSnapshot().boxes.directions).toBe("a\nb\nc\nd");
    void session.undo();
    void session.undo();
    void session.undo();
    await vi.advanceTimersByTimeAsync(5000);
    expect(session.getSnapshot().boxes.directions).toBe("a");
    void session.redo();
    void session.redo();
    await vi.advanceTimersByTimeAsync(5000);
    expect(session.getSnapshot().boxes.directions).toBe("a\nb\nc");
  });

  it("typing then clicking Undo at once, twice", async () => {
    const session = setUp(300);
    session.setBox("directions", "a");
    await vi.advanceTimersByTimeAsync(1500);
    session.setBox("directions", "a\nb");
    // Before the pause that keeps it.
    void session.undo();
    await vi.advanceTimersByTimeAsync(50);
    void session.undo();
    await vi.advanceTimersByTimeAsync(5000);
    expect(session.getSnapshot().boxes.directions).toBe("");
  });

  it("clicks while the previous one is still being kept", async () => {
    const session = setUp(300);
    for (const text of ["a", "a\nb", "a\nb\nc"]) {
      session.setBox("directions", text);
      await vi.advanceTimersByTimeAsync(1500);
    }
    void session.undo();
    await vi.advanceTimersByTimeAsync(100);
    void session.undo();
    await vi.advanceTimersByTimeAsync(100);
    void session.redo();
    await vi.advanceTimersByTimeAsync(5000);
    expect(session.getSnapshot().boxes.directions).toBe("a\nb");
  });
});
