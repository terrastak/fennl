import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { listEditorExtensions, type ListEditorEvents } from "./extensions";

const events: { current: ListEditorEvents } = {
  current: {
    change: () => {},
    undo: () => {},
    redo: () => {},
    heading: () => {},
    cursor: () => {},
    question: () => {},
    moved: () => {},
    link: () => {},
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
