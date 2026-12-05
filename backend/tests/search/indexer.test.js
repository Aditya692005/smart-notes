import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../../src/config/env.js";
import { Note } from "../../src/models/Note.js";
import { NoteChunk } from "../../src/models/NoteChunk.js";
import { startIndexer, wakeIndexer, MAX_INDEX_ATTEMPTS } from "../../src/jobs/indexer.js";
import { embedWithGemini } from "../../src/services/embeddings/gemini.embeddings.js";
import { needsReindex } from "../../src/services/search/reindex.js";
import { ApiError } from "../../src/utils/ApiError.js";
import { useTestDb } from "../helpers/db.js";
import { createUser } from "../helpers/factories.js";
import { fakeEmbed } from "../helpers/fakeEmbeddings.js";

// The real indexer and database (transactions included); only the embedding model is a fake
vi.mock("../../src/services/embeddings/gemini.embeddings.js", () => ({ embedWithGemini: vi.fn() }));

useTestDb();

let alice;
beforeEach(async () => {
  vi.resetAllMocks();
  embedWithGemini.mockImplementation(fakeEmbed);
  alice = await createUser();
});

const SEGMENTS = [
  { start: 0, end: 30, text: "Today we cover database normalisation and why redundancy causes update anomalies." },
  { start: 30, end: 75, text: "First normal form requires atomic values in every column of a table." },
  { start: 75, end: 120, text: "Second normal form removes partial dependencies on a composite key." },
];

function finishedNote(fields = {}) {
  return Note.create({
    user: alice.user._id,
    title: "DBMS lecture 4",
    sourceType: "youtube",
    sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    status: "done",
    transcript: { text: SEGMENTS.map((s) => s.text).join(" "), segments: SEGMENTS, source: "captions" },
    notes: {
      summary: "Normal forms and why they matter.",
      keyPoints: ["1NF needs atomic values"],
      actionItems: ["Read chapter 7"],
      keywords: ["normalisation", "1NF"],
    },
    ...fields,
  });
}

// Runs the indexer and waits until the note's index reaches `status`
async function indexed(noteId, status = "ready") {
  wakeIndexer();
  return vi.waitFor(
    async () => {
      const note = await Note.findById(noteId);
      expect(note.searchIndex?.status).toBe(status);
      return note;
    },
    { timeout: 5000, interval: 20 },
  );
}

// Changes a note the way an edit through the API does (which marks it for re-indexing)
function editNote(noteId, changes) {
  const reindex = needsReindex();
  return Note.updateOne({ _id: noteId }, { $set: { ...changes, ...reindex.$set }, $unset: reindex.$unset });
}

const chunksOf = (noteId) => NoteChunk.find({ note: noteId }).select("+embedding").sort({ order: 1 }).lean();
const textsEmbedded = () => embedWithGemini.mock.calls.flatMap(([texts]) => texts);

describe("indexing a note", () => {
  it("stores a summary piece and timed transcript pieces, each with its embedding", async () => {
    const note = await finishedNote();

    const done = await indexed(note._id);

    expect(done.searchIndex).toMatchObject({ status: "ready", model: env.embeddingModel, chunks: 2 });
    expect(done.searchIndex.indexedAt).toBeInstanceOf(Date);
    expect(done.searchIndex.token).toBeUndefined();
    expect(done.updatedAt).toEqual(note.updatedAt); // indexing isn't an edit by the user

    const [summary, transcript] = await chunksOf(note._id);
    expect(summary).toMatchObject({ kind: "summary", user: alice.user._id, model: env.embeddingModel });
    expect(summary.text).toContain("Title: DBMS lecture 4");
    expect(summary.text).toContain("Read chapter 7");
    expect(transcript).toMatchObject({ kind: "transcript", start: 0, end: 120 });
    expect(transcript.text).toContain("Second normal form");
    for (const chunk of [summary, transcript]) {
      expect(chunk.embedding).toHaveLength(768);
      expect(Math.hypot(...chunk.embedding)).toBeCloseTo(1, 5); // unit length
    }
    // Embedded as passages to be searched (not as questions)
    expect(embedWithGemini.mock.calls[0][1]).toMatchObject({ taskType: "RETRIEVAL_DOCUMENT", dimensions: 768 });
  });

  it("also indexes notes made before search existed, and skips notes that aren't finished", async () => {
    const old = await finishedNote(); // no searchIndex field at all, like an old note
    const processing = await finishedNote({ status: "summarizing" });
    const noSpeech = await finishedNote({ transcript: { text: "", segments: [] } });

    await indexed(old._id);

    expect((await Note.findById(processing._id)).searchIndex?.status).toBeUndefined();
    expect((await Note.findById(noSpeech._id)).searchIndex?.status).toBeUndefined();
    expect(await NoteChunk.countDocuments({ note: { $in: [processing._id, noSpeech._id] } })).toBe(0);
  });

  it("only embeds the pieces that changed when a note is edited", async () => {
    const note = await finishedNote();
    await indexed(note._id);
    const before = await chunksOf(note._id);
    embedWithGemini.mockClear();

    // Renamed: only the summary piece (which contains the title) changes
    await editNote(note._id, { title: "Normal forms" });
    await indexed(note._id);

    expect(textsEmbedded()).toHaveLength(1);
    expect(textsEmbedded()[0]).toContain("Title: Normal forms");
    const after = await chunksOf(note._id);
    expect(after).toHaveLength(2);
    expect(after[1].embedding).toEqual(before[1].embedding); // transcript piece reused
  });

  it("re-indexes everything when the embedding model changes", async () => {
    const note = await finishedNote();
    await indexed(note._id);
    embedWithGemini.mockClear();
    const original = env.embeddingModel;
    env.embeddingModel = "newer-embedding-model";
    try {
      wakeIndexer();
      await vi.waitFor(async () => expect((await Note.findById(note._id)).searchIndex.model).toBe("newer-embedding-model"));
      expect(textsEmbedded()).toHaveLength(2); // vectors of different models can't be mixed
      expect(new Set((await chunksOf(note._id)).map((c) => c.model))).toEqual(new Set(["newer-embedding-model"]));
    } finally {
      env.embeddingModel = original;
    }
  });
});

describe("indexing safely", () => {
  // Embedding waits until the test lets it continue
  function pauseEmbedding() {
    let resume;
    const paused = new Promise((resolve) => (resume = resolve));
    embedWithGemini.mockImplementationOnce(async (texts) => {
      await paused;
      return fakeEmbed(texts);
    });
    return resume;
  }

  it("doesn't save pieces of the old text when the note is edited mid-indexing; it indexes again", async () => {
    const note = await finishedNote();
    const resume = pauseEmbedding();
    wakeIndexer();
    await vi.waitFor(() => expect(embedWithGemini).toHaveBeenCalled());

    // Edited while the old text is being embedded
    await editNote(note._id, { "notes.summary": "Edited summary." });
    resume();

    const done = await indexed(note._id);
    const [summary] = await chunksOf(note._id);
    expect(summary.text).toContain("Edited summary.");
    expect(done.searchIndex.chunks).toBe(2);
    expect(await NoteChunk.countDocuments({ note: note._id })).toBe(2); // no duplicates
  });

  it("leaves no pieces behind when the note is deleted mid-indexing", async () => {
    const note = await finishedNote();
    const resume = pauseEmbedding();
    wakeIndexer();
    await vi.waitFor(() => expect(embedWithGemini).toHaveBeenCalled());

    await Note.deleteOne({ _id: note._id });
    await NoteChunk.deleteMany({ note: note._id }); // what DELETE /api/notes/:id does
    resume();

    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(await NoteChunk.countDocuments({ note: note._id })).toBe(0);
  });

  it("picks up a note whose indexer died (its lock ran out)", async () => {
    const note = await finishedNote({
      searchIndex: { status: "indexing", token: "dead", lockedUntil: new Date(Date.now() - 1000), attempts: 1 },
    });
    expect((await indexed(note._id)).searchIndex.chunks).toBe(2);
  });

  it("leaves a note another indexer is working on alone", async () => {
    const note = await finishedNote({
      searchIndex: { status: "indexing", token: "busy", lockedUntil: new Date(Date.now() + 60_000) },
    });
    wakeIndexer();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(embedWithGemini).not.toHaveBeenCalled();
    expect((await Note.findById(note._id)).searchIndex.status).toBe("indexing");
  });
});

describe("indexing failures", () => {
  it("are retried later when temporary (e.g. embedding quota)", async () => {
    embedWithGemini.mockRejectedValueOnce(new ApiError(503, "Embedding service error (429)", { retryable: true }));
    const note = await finishedNote();

    const waiting = await indexed(note._id, "pending");
    expect(waiting.searchIndex.error).toMatch(/429/);
    expect(waiting.searchIndex.runAfter.getTime()).toBeGreaterThan(Date.now() + 20_000);

    await Note.updateOne({ _id: note._id }, { $set: { "searchIndex.runAfter": new Date(0) } }); // due now
    const done = await indexed(note._id);
    expect(done.searchIndex.error).toBeUndefined();
    expect(done.searchIndex.attempts).toBe(0);
  });

  it("give up after the last attempt, or at once when retrying can't help", async () => {
    embedWithGemini.mockRejectedValue(new ApiError(503, "Embedding service error (503)", { retryable: true }));
    const note = await finishedNote({ searchIndex: { status: "pending", attempts: MAX_INDEX_ATTEMPTS - 1 } });
    expect((await indexed(note._id, "failed")).searchIndex.error).toMatch(/503/);

    embedWithGemini.mockRejectedValue(new ApiError(502, "Embedding service error (400): bad request"));
    const other = await finishedNote();
    expect((await indexed(other._id, "failed")).searchIndex.attempts).toBe(1);
  });

  it("get one more try when the worker restarts (e.g. after fixing the API key)", async () => {
    embedWithGemini.mockRejectedValueOnce(new ApiError(500, "GEMINI_API_KEY is not set", { retryable: false }));
    const note = await finishedNote();
    await indexed(note._id, "failed");

    await startIndexer();

    const done = await indexed(note._id);
    expect(done.searchIndex.error).toBeUndefined();
  });
});
