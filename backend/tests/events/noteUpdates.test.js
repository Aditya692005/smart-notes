import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Note } from "../../src/models/Note.js";
import { noteEvents } from "../../src/events/noteEvents.js";
import { startNoteUpdates } from "../../src/events/noteUpdates.js";
import { useTestDb } from "../helpers/db.js";
import { createNote, createUser } from "../helpers/factories.js";

// The real change stream on the test database (a one-member replica set, like Atlas)
useTestDb();

let feed;
const events = [];
const record = (event) => events.push(event);

beforeAll(async () => {
  noteEvents.on("update", record);
  feed = startNoteUpdates();
  await feed.ready;
});
afterAll(async () => {
  noteEvents.off("update", record);
  await feed.close();
});
afterEach(() => {
  events.length = 0;
});

const eventsFor = (noteId) => events.filter(({ note }) => String(note._id) === String(noteId));
// Waits until `count` events for the note have arrived and returns them
async function waitForEvents(noteId, count) {
  await vi.waitFor(() => expect(eventsFor(noteId)).toHaveLength(count), { timeout: 5000 });
  return eventsFor(noteId);
}

describe("note updates from the database", () => {
  it("send a new note whole, to its owner", async () => {
    const { user } = await createUser();
    const note = await Note.create({ user: user._id, title: "Lecture", sourceType: "audio", status: "queued" });

    const [event] = await waitForEvents(note._id, 1);
    expect(event.userId).toBe(String(user._id));
    expect(event.note).toMatchObject({ title: "Lecture", sourceType: "audio", status: "queued", progress: 0 });
    expect(event.note.createdAt).toBeInstanceOf(Date);
    expect(event.note.user).toBeUndefined(); // only what the dashboard shows
  });

  it("send only the fields that changed, whichever way the note was saved", async () => {
    const { user } = await createUser();
    const note = await Note.create({ user: user._id, title: "Lecture", sourceType: "audio", status: "queued" });

    await Note.updateOne({ _id: note._id }, { $set: { status: "transcribing", progress: 35 } });
    const doc = await Note.findById(note._id);
    doc.progress = 70;
    await doc.save();

    const [, first, second] = await waitForEvents(note._id, 3);
    expect(first).toEqual({
      userId: String(user._id),
      note: { _id: note._id, status: "transcribing", progress: 35 },
    });
    expect(second.note).toEqual({ _id: note._id, progress: 70 });
  });

  it("send a cleared field as null, so the browser drops it", async () => {
    const { user } = await createUser();
    const note = await createNote(user, { status: "queued", error: "Temporarily overloaded" });
    await waitForEvents(note._id, 1);

    await Note.updateOne({ _id: note._id }, { $set: { status: "extracting" }, $unset: { error: 1 } });

    const [, event] = await waitForEvents(note._id, 2);
    expect(event.note).toEqual({ _id: note._id, status: "extracting", error: null });
  });

  it("don't send changes the browser doesn't show (transcript saves, lease renewals, timings)", async () => {
    const { user } = await createUser();
    const note = await Note.create({ user: user._id, title: "Live", sourceType: "live", status: "recording" });
    await waitForEvents(note._id, 1);

    await Note.updateOne({ _id: note._id }, { $set: { "transcript.text": "Hello", "lease.expiresAt": new Date() } });
    await Note.updateOne({ _id: note._id }, { $set: { timings: { totalMs: 5 } } });
    await Note.updateOne({ _id: note._id }, { $set: { status: "queued" } }); // this one is shown

    const [, event] = await waitForEvents(note._id, 2);
    expect(event.note).toEqual({ _id: note._id, status: "queued" });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(eventsFor(note._id)).toHaveLength(2);
  });

  it("find the owner of a note created before the feed started", async () => {
    const { user } = await createUser();
    // Inserted directly, as if before this process started: its insert event was never seen
    const { insertedId } = await Note.collection.insertOne({
      user: user._id,
      title: "Old",
      sourceType: "audio",
      status: "queued",
      progress: 0,
    });
    await waitForEvents(insertedId, 1);
    await createUser(); // a later write, so the new feed below starts after the note's insert
    events.length = 0;
    const restarted = startNoteUpdates(); // a fresh process: it never saw the insert...
    await restarted.ready;
    try {
      await Note.updateOne({ _id: insertedId }, { $set: { progress: 50 } });
      // ...but it looks the owner up, so both feeds route the update to the owner
      const received = await waitForEvents(insertedId, 2);
      for (const event of received) {
        expect(event).toEqual({ userId: String(user._id), note: { _id: insertedId, progress: 50 } });
      }
    } finally {
      await restarted.close();
    }
  });

  it("deliver many quick changes in the order they happened", async () => {
    const { user } = await createUser();
    const note = await Note.create({ user: user._id, title: "Lecture", sourceType: "audio", status: "queued" });
    for (let progress = 1; progress <= 20; progress++) {
      await Note.updateOne({ _id: note._id }, { $set: { progress } });
    }

    const received = await waitForEvents(note._id, 21);
    expect(received.slice(1).map(({ note: n }) => n.progress)).toEqual([...Array(20).keys()].map((i) => i + 1));
  });
});
