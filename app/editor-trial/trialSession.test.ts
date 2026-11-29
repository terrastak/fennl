import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrialSession } from "./trialSession";

describe("TrialSession", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const start = { ingredients: "For the crust:\n1 cup flour", directions: "Mix." };

  it("makes one undo step per pause in typing", () => {
    const s = new TrialSession(start);
    s.setText("ingredients", "For the crust:\n1 cup flour\n2");
    s.setText("ingredients", "For the crust:\n1 cup flour\n2 eggs");
    vi.advanceTimersByTime(1000);
    s.setText("ingredients", "For the crust:\n1 cup flour\n2 eggs\nsalt");
    s.undo();
    expect(s.getSnapshot().ingredients.text).toBe("For the crust:\n1 cup flour\n2 eggs");
    s.undo();
    expect(s.getSnapshot().ingredients.text).toBe(start.ingredients);
    expect(s.getSnapshot().canUndo).toBe(false);
    s.redo();
    s.redo();
    expect(s.getSnapshot().ingredients.text).toBe("For the crust:\n1 cup flour\n2 eggs\nsalt");
  });

  it("keeps a paste apart from what was typed before it", () => {
    const s = new TrialSession(start);
    s.setText("directions", "Mix well.");
    s.setText("directions", "Mix well.\nBake.\n\nCool.", true);
    s.undo();
    expect(s.getSnapshot().directions.text).toBe("Mix well.");
  });

  it("keeps the Heading button's choice on its line, as an undo step", () => {
    const s = new TrialSession(start);
    s.setHeading("ingredients", 0, false);
    expect([...s.getSnapshot().ingredients.choices]).toEqual([[0, false]]);
    s.setText("ingredients", "\n\nFor the crust:\n1 cup flour");
    expect([...s.getSnapshot().ingredients.choices]).toEqual([[2, false]]);
    s.undo();
    s.undo();
    expect([...s.getSnapshot().ingredients.choices]).toEqual([]);
  });

  it("starts again with nothing to undo", () => {
    const s = new TrialSession(start);
    s.setText("directions", "Stir.");
    s.reset();
    expect(s.getSnapshot()).toMatchObject({ canUndo: false, canRedo: false });
    expect(s.getSnapshot().directions.text).toBe("Mix.");
  });
});
