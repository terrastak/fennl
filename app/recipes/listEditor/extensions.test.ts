import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import {
  linkWords,
  listEditorExtensions,
  replaceWordSpans,
  unlinkWords,
  wordLinkAt,
  wordSpansOf,
  type ListEditorEvents,
} from "./extensions";

const events: { current: ListEditorEvents } = {
  current: {
    change: () => {},
    undo: () => {},
    redo: () => {},
    heading: () => {},
    cursor: () => {},
    question: () => {},
    moved: () => {},
    wordLinks: () => {},
    linkKey: () => false,
    emptyTool: () => {},
    contextMenu: () => false,
    selection: () => {},
    escape: () => false,
    submit: () => false,
  },
};

const notes = (doc: string, maxLength: number) =>
  EditorState.create({
    doc,
    extensions: listEditorExtensions({ kind: "notes", label: "Notes", events, maxLength })
      .extensions,
  });

describe("the most characters a box holds", () => {
  it("refuses typing past it", () => {
    const state = notes("123456789", 10);
    const typed = state.update({ changes: { from: 9, insert: "0" }, userEvent: "input.type" });
    expect(typed.state.doc.toString()).toBe("1234567890");
    const more = typed.state.update({
      changes: { from: 10, insert: "x" },
      userEvent: "input.type",
    });
    expect(more.state.doc.toString()).toBe("1234567890");
  });

  it("keeps what fits of a paste, as a text box does", () => {
    const state = notes("12345", 10);
    const pasted = state.update({
      changes: { from: 5, insert: "abcdefghij" },
      userEvent: "input.paste",
    }).state;
    expect(pasted.doc.toString()).toBe("12345abcde");
    expect(pasted.selection.main.head).toBe(10);
    // Never half an emoji.
    const emoji = notes("1234", 6).update({
      changes: { from: 4, insert: "a😀b" },
      userEvent: "input.paste",
    }).state;
    expect(emoji.doc.toString()).toBe("1234a");
  });
});

describe("linked words in the box (U49)", () => {
  const A = "11111111-1111-4111-8111-111111111111";
  const box = (doc: string) =>
    EditorState.create({
      doc,
      extensions: listEditorExtensions({ kind: "directions", label: "Directions", events })
        .extensions,
    });

  it("follow the words as they're typed, and grow only inside", () => {
    let state = box("Serve with warm tortillas.").update({
      effects: replaceWordSpans([{ line: 0, from: 11, to: 25, recipeId: A }]),
    }).state;
    // Typed before the words, and right after them: the link stays on the same words.
    state = state.update({ changes: { from: 0, insert: "Hot. " } }).state;
    state = state.update({ changes: { from: 30, insert: "!" } }).state;
    expect(wordSpansOf(state)).toEqual([{ line: 0, from: 16, to: 30, recipeId: A }]);
    expect(wordLinkAt(state, 20)).toEqual({ from: 16, to: 30, recipeId: A });
    // Typed inside: part of the link.
    state = state.update({ changes: { from: 21, insert: "corn " } }).state;
    expect(state.sliceDoc(16, 35)).toBe("warm corn tortillas");
    expect(wordSpansOf(state)).toEqual([{ line: 0, from: 16, to: 35, recipeId: A }]);
  });

  it("links and unlinks words, several on a line", () => {
    let state = box("Salsa and chips").update({ effects: linkWords(0, 5, A) }).state;
    state = state.update({ effects: linkWords(10, 15, A) }).state;
    expect(wordSpansOf(state).map((s) => [s.from, s.to])).toEqual([
      [0, 5],
      [10, 15],
    ]);
    state = state.update({ effects: unlinkWords(0, 5) }).state;
    expect(wordSpansOf(state).map((s) => [s.from, s.to])).toEqual([[10, 15]]);
  });
});
