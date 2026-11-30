import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TextHistory } from "./textHistory";

describe("TextHistory (the note card's Undo, U28 part 2)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("makes one undo step per pause in typing", () => {
    const h = new TextHistory({ text: "", links: null });
    h.setText("Serve");
    h.setText("Serve hot");
    vi.advanceTimersByTime(1000);
    h.setText("Serve hot.\nKeeps 3 days.");
    h.undo();
    expect(h.getSnapshot().text).toBe("Serve hot");
    h.undo();
    expect(h.getSnapshot()).toMatchObject({ text: "", canUndo: false, canRedo: true });
    h.redo();
    h.redo();
    expect(h.getSnapshot().text).toBe("Serve hot.\nKeeps 3 days.");
  });

  it("keeps a paste apart from what was typed before it, blank lines as pasted", () => {
    const h = new TextHistory({ text: "", links: null });
    h.setText("Tips:");
    h.setText("Tips:\n\n\nFreeze it.", true);
    expect(h.getSnapshot().text).toBe("Tips:\n\n\nFreeze it.");
    h.undo();
    expect(h.getSnapshot().text).toBe("Tips:");
  });

  it("keeps links on their lines, each made or taken away as an undo step", () => {
    const h = new TextHistory({
      text: "Serve with the gravy.",
      links: [{ text: "Serve with the gravy.", recipeId: "gravy" }],
    });
    // The link follows its line as lines come and go.
    h.setText("Serving:\nServe with the gravy.");
    expect(h.getSnapshot().links).toEqual([{ text: "Serve with the gravy.", recipeId: "gravy" }]);
    h.setLink(0, "other");
    // A heading can't link: nothing changes, no step.
    expect(h.getSnapshot().links).toEqual([{ text: "Serve with the gravy.", recipeId: "gravy" }]);
    h.setLink(1, null);
    expect(h.getSnapshot().links).toBeNull();
    h.undo();
    expect(h.getSnapshot().links).toEqual([{ text: "Serve with the gravy.", recipeId: "gravy" }]);
    h.undo();
    expect(h.getSnapshot().text).toBe("Serve with the gravy.");
  });
});
