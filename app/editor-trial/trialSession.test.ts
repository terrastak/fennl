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

  it("keeps links on their lines, each made or taken away as an undo step", () => {
    const s = new TrialSession({
      ...start,
      links: [{ kind: "ingredients", words: "flour", recipeId: "r-flour" }],
    });
    expect(s.getSnapshot().ingredients.links).toEqual([{ line: 1, recipeId: "r-flour" }]);
    // The link follows its line as lines come and go.
    s.setText("ingredients", "For the crust:\n\n1 cup flour, sifted");
    expect(s.getSnapshot().ingredients.links).toEqual([{ line: 2, recipeId: "r-flour" }]);
    s.setLink("ingredients", 2, null);
    expect(s.getSnapshot().ingredients.links).toEqual([]);
    s.setLink("ingredients", 2, "r-other");
    expect(s.getSnapshot().ingredients.links).toEqual([{ line: 2, recipeId: "r-other" }]);
    // Never on a heading or a blank line.
    s.setLink("ingredients", 0, "r-other");
    s.setLink("ingredients", 1, "r-other");
    expect(s.getSnapshot().ingredients.links).toHaveLength(1);
    s.undo();
    expect(s.getSnapshot().ingredients.links).toEqual([]);
    s.undo();
    expect(s.getSnapshot().ingredients.links).toEqual([{ line: 2, recipeId: "r-flour" }]);
    s.redo();
    s.redo();
    expect(s.getSnapshot().ingredients.links).toEqual([{ line: 2, recipeId: "r-other" }]);
  });

  it("drops a line's link when it becomes a heading, in the same undo step", () => {
    const s = new TrialSession({
      ...start,
      links: [{ kind: "ingredients", words: "flour", recipeId: "r-flour" }],
    });
    s.setHeading("ingredients", 1, true);
    expect(s.getSnapshot().ingredients.links).toEqual([]);
    expect(s.getSnapshot().ingredients.lines[1]?.linkedRecipeId).toBeUndefined();
    s.undo();
    expect(s.getSnapshot().ingredients.links).toEqual([{ line: 1, recipeId: "r-flour" }]);
    // Made a heading by typing a colon at its end, too.
    const words = new TrialSession({
      ingredients: "Pie pastry\n1 cup flour",
      directions: "Mix.",
      links: [{ kind: "ingredients", words: "pastry", recipeId: "r-pastry" }],
    });
    words.setText("ingredients", "Pie pastry:\n1 cup flour", true);
    expect(words.getSnapshot().ingredients.lines[0]?.heading).toBe(true);
    expect(words.getSnapshot().ingredients.links).toEqual([]);
  });

  it("keeps the notes, with the same undo steps", () => {
    const s = new TrialSession({ ...start, notes: "Freezes well." });
    s.setText("notes", "Freezes well for a month.");
    vi.advanceTimersByTime(1000);
    expect(s.getSnapshot().notes.text).toBe("Freezes well for a month.");
    s.undo();
    expect(s.getSnapshot().notes.text).toBe("Freezes well.");
  });
});
