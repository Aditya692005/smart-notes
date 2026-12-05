import { describe, expect, it } from "vitest";
import { applyNoteUpdate, mergeNoteUpdate } from "./noteUpdates.js";

const note = (id, fields = {}) => ({
  _id: id,
  title: `Note ${id}`,
  sourceType: "audio",
  status: "transcribing",
  progress: 35,
  createdAt: "2026-12-05T10:00:00.000Z",
  ...fields,
});

describe("applyNoteUpdate", () => {
  it("merges a partial update into the note it belongs to", () => {
    const notes = [note("a"), note("b")];
    const updated = applyNoteUpdate(notes, { _id: "b", progress: 70, status: "summarizing" });
    expect(updated).toEqual([note("a"), note("b", { progress: 70, status: "summarizing" })]);
  });

  it("drops a field the server cleared", () => {
    const notes = [note("a", { status: "queued", error: "Overloaded", runAfter: "2026-12-05T10:01:00.000Z" })];
    const [updated] = applyNoteUpdate(notes, { _id: "a", status: "extracting", error: null, runAfter: null });
    expect(updated).toEqual(note("a", { status: "extracting" }));
    expect("error" in updated).toBe(false);
  });

  it("adds a new note at the top when it fits the list", () => {
    const fresh = note("new", { status: "queued", progress: 0 });
    expect(applyNoteUpdate([note("a")], fresh).map((n) => n._id)).toEqual(["new", "a"]);
    expect(applyNoteUpdate([note("a")], fresh, () => false).map((n) => n._id)).toEqual(["a"]);
  });

  it("ignores a partial update for a note that isn't in the list", () => {
    const notes = [note("a")];
    expect(applyNoteUpdate(notes, { _id: "older", progress: 50 })).toBe(notes);
  });
});

describe("mergeNoteUpdate", () => {
  it("keeps everything the update doesn't mention", () => {
    const full = note("a", { transcript: { text: "Hello" } });
    expect(mergeNoteUpdate(full, { _id: "a", progress: 90 })).toEqual({ ...full, progress: 90 });
  });
});
