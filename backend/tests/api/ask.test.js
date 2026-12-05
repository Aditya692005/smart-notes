import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { Note } from "../../src/models/Note.js";
import { NoteChunk } from "../../src/models/NoteChunk.js";
import { wakeIndexer } from "../../src/jobs/indexer.js";
import { embedWithGemini } from "../../src/services/embeddings/gemini.embeddings.js";
import { generateJsonWithGemini } from "../../src/services/llm/gemini.provider.js";
import { AnswerSchema } from "../../src/services/ask/askPrompt.js";
import { NOTHING_FOUND } from "../../src/services/ask/ask.service.js";
import { useTestDb } from "../helpers/db.js";
import { createUser } from "../helpers/factories.js";
import { fakeEmbed } from "../helpers/fakeEmbeddings.js";

// The whole path is real (indexing, hybrid search, prompt, citations); only the two AI
// services are fakes: embeddings (word-based, see fakeEmbeddings.js) and the answer
vi.mock("../../src/services/embeddings/gemini.embeddings.js", () => ({ embedWithGemini: vi.fn() }));
vi.mock("../../src/services/llm/gemini.provider.js", () => ({ generateJsonWithGemini: vi.fn() }));

useTestDb();

let alice;
let bob;

beforeEach(async () => {
  vi.resetAllMocks();
  embedWithGemini.mockImplementation(fakeEmbed);
  generateJsonWithGemini.mockResolvedValue({
    answer: "Second normal form removes partial dependencies [1].",
    answerable: true,
    citations: [1],
  });
  alice = await createUser();
  bob = await createUser();
});

// A finished note from timed segments, indexed for search
async function indexedNote(owner, { title, segments, sourceType = "audio", sourceUrl }) {
  const note = await Note.create({
    user: owner.user._id,
    title,
    sourceType,
    sourceUrl,
    status: "done",
    transcript: { text: segments.map((s) => s.text).join(" "), segments, source: "speech-to-text" },
  });
  wakeIndexer();
  await vi.waitFor(async () => expect((await Note.findById(note._id)).searchIndex?.status).toBe("ready"), {
    timeout: 5000,
    interval: 20,
  });
  return note;
}

const DBMS = {
  title: "DBMS lecture 4",
  sourceType: "youtube",
  sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  segments: [
    { start: 600, end: 700, text: "Second normal form removes partial dependencies on a composite key." },
  ],
};
const BIOLOGY = {
  title: "Biology: cells",
  segments: [{ start: 0, end: 90, text: "Mitochondria produce energy for the cell through respiration." }],
};

const ask = (user, body) => request(app).post("/api/ask").set("Authorization", user.auth).send(body);
const sourcesSentToAi = () => generateJsonWithGemini.mock.calls[0][0].prompt;

describe("POST /api/ask", () => {
  it("answers from the right recording, citing the moment in it", async () => {
    const dbms = await indexedNote(alice, DBMS);
    await indexedNote(alice, BIOLOGY);

    const res = await ask(alice, { question: "What does second normal form remove?" });

    expect(res.status).toBe(200);
    expect(res.body.answer).toBe("Second normal form removes partial dependencies [1].");
    expect(res.body.answerable).toBe(true);
    const [first] = res.body.sources;
    expect(first).toMatchObject({
      number: 1,
      noteId: String(dbms._id),
      noteTitle: "DBMS lecture 4",
      kind: "transcript",
      timeRange: "10:00 - 11:40",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=600s", // opens the video at that moment
      cited: true,
    });

    // The AI got numbered sources with their recording and time, and the question
    const request = generateJsonWithGemini.mock.calls[0][0];
    expect(request.schema).toBe(AnswerSchema);
    expect(request.prompt).toContain('<source number="1" recording="DBMS lecture 4" type="transcript excerpt" time="10:00 - 11:40">');
    expect(request.prompt).toContain("Question: What does second normal form remove?");
    // The question was embedded as a question
    expect(embedWithGemini).toHaveBeenLastCalledWith(["What does second normal form remove?"], {
      taskType: "RETRIEVAL_QUERY",
      dimensions: 768,
      signal: undefined,
    });
  });

  it("never uses another user's recordings", async () => {
    await indexedNote(bob, { ...DBMS, title: "Bob's private DBMS notes" });

    const res = await ask(alice, { question: "What does second normal form remove?" });

    expect(res.body).toEqual({ answer: NOTHING_FOUND, answerable: false, sources: [] });
    expect(generateJsonWithGemini).not.toHaveBeenCalled(); // nothing found: no AI call
  });

  it("can be limited to one note", async () => {
    await indexedNote(alice, DBMS);
    const biology = await indexedNote(alice, BIOLOGY);

    await ask(alice, { question: "What does second normal form remove?", noteId: String(biology._id) });

    expect(sourcesSentToAi()).toContain("Biology: cells");
    expect(sourcesSentToAi()).not.toContain("DBMS lecture 4");
  });

  it("refuses to look inside someone else's note", async () => {
    const bobsNote = await indexedNote(bob, DBMS);
    const res = await ask(alice, { question: "What is in this note?", noteId: String(bobsNote._id) });
    expect(res.status).toBe(404);
  });

  it("drops citations of sources that don't exist", async () => {
    await indexedNote(alice, DBMS);
    generateJsonWithGemini.mockResolvedValue({
      answer: "It removes partial dependencies [1][7].",
      answerable: true,
      citations: [1, 9],
    });

    const res = await ask(alice, { question: "What does second normal form remove?" });

    expect(res.body.answer).toBe("It removes partial dependencies [1].");
    expect(res.body.sources.filter((s) => s.cited).map((s) => s.number)).toEqual([1]);
  });

  it("marks nothing as cited when the recordings don't answer the question", async () => {
    await indexedNote(alice, DBMS);
    generateJsonWithGemini.mockResolvedValue({
      answer: "Your recordings don't seem to cover this.",
      answerable: false,
      citations: [],
    });

    const res = await ask(alice, { question: "When is the second normal form exam?" });

    expect(res.body.answerable).toBe(false);
    expect(res.body.sources.every((s) => !s.cited)).toBe(true);
  });

  it.each([
    [{}, /type a question/],
    [{ question: "  " }, /type a question/],
    [{ question: "x".repeat(501) }, /500 characters/],
    [{ question: "What is 2NF?", noteId: "not-an-id" }, /Invalid note id/],
  ])("rejects %j", async (body, message) => {
    const res = await ask(alice, body);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
  });

  it("needs a login", async () => {
    expect((await request(app).post("/api/ask").send({ question: "What is 2NF?" })).status).toBe(401);
  });

  it("has its own daily limit, separate from recordings", async () => {
    const original = env.dailyAskLimit;
    env.dailyAskLimit = 2;
    const addRecording = () =>
      request(app)
        .post("/api/upload/youtube")
        .set("Authorization", alice.auth)
        .send({ url: "https://youtu.be/dQw4w9WgXcQ" });
    try {
      // 4 of the 5 recordings allowed in these tests: questions are still all available
      for (let i = 0; i < 4; i++) expect((await addRecording()).status).toBe(202);

      expect((await ask(alice, { question: "First question?" })).status).toBe(200);
      expect((await ask(alice, { question: "Second question?" })).status).toBe(200);
      const third = await ask(alice, { question: "Third question?" });
      expect(third.status).toBe(429);
      expect(third.body.message).toMatch(/2 questions per 24 hours/);

      // ...and the questions didn't use up recordings: the 5th is still allowed
      expect((await addRecording()).status).toBe(202);
      expect((await addRecording()).status).toBe(429);
    } finally {
      env.dailyAskLimit = original;
    }
  });
});

describe("GET /api/search", () => {
  const search = (user, query) =>
    request(app).get("/api/search").query(query).set("Authorization", user.auth);

  it("finds passages containing the words, with their recording and time, without the AI", async () => {
    const biology = await indexedNote(alice, BIOLOGY);
    await indexedNote(alice, DBMS);
    embedWithGemini.mockClear();

    const res = await search(alice, { q: "mitochondria" });

    expect(res.status).toBe(200);
    expect(res.body.passages).toHaveLength(1);
    expect(res.body.passages[0]).toMatchObject({
      noteId: String(biology._id),
      noteTitle: "Biology: cells",
      timeRange: "0:00 - 1:30",
    });
    expect(res.body.passages[0].text).toContain("Mitochondria produce energy");
    expect(embedWithGemini).not.toHaveBeenCalled();
    expect(generateJsonWithGemini).not.toHaveBeenCalled();
  });

  it("only searches the user's own recordings", async () => {
    await indexedNote(bob, BIOLOGY);
    expect((await search(alice, { q: "mitochondria" })).body.passages).toEqual([]);
  });

  it("rejects a search that is too short", async () => {
    expect((await search(alice, { q: "a" })).status).toBe(400);
  });
});

describe("keeping the search index in step with notes", () => {
  it("re-indexes after the title or notes are edited, but not after a mindmap edit", async () => {
    const note = await indexedNote(alice, DBMS);

    await request(app).patch(`/api/notes/${note._id}`).set("Authorization", alice.auth).send({ mindmap: "# 2NF" });
    expect((await Note.findById(note._id)).searchIndex.status).toBe("ready");

    await request(app).patch(`/api/notes/${note._id}`).set("Authorization", alice.auth).send({ title: "2NF" });
    expect((await Note.findById(note._id)).searchIndex.status).toBe("pending");
  });

  it("removes a note's pieces when the note is deleted", async () => {
    const note = await indexedNote(alice, DBMS);
    expect(await NoteChunk.countDocuments({ note: note._id })).toBeGreaterThan(0);

    await request(app).delete(`/api/notes/${note._id}`).set("Authorization", alice.auth).expect(204);

    expect(await NoteChunk.countDocuments({ note: note._id })).toBe(0);
  });

  it("never sends the indexer's lock fields to the browser", async () => {
    const note = await Note.create({
      user: alice.user._id,
      title: "Locked",
      sourceType: "audio",
      status: "done",
      searchIndex: { status: "indexing", token: "secret", lockedUntil: new Date() },
    });
    const res = await request(app).get(`/api/notes/${note._id}`).set("Authorization", alice.auth);
    expect(res.body.searchIndex).toEqual({ status: "indexing" });
  });
});
