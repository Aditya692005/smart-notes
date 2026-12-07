import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { Flashcard } from "../../src/models/Flashcard.js";
import { Usage } from "../../src/models/Usage.js";
import { generateJsonWithGemini } from "../../src/services/llm/gemini.provider.js";
import { FlashcardsSchema } from "../../src/services/flashcards/generate.js";
import { useTestDb } from "../helpers/db.js";
import { createNote, createUser } from "../helpers/factories.js";

// The AI that writes the cards is a fake
vi.mock("../../src/services/llm/gemini.provider.js", () => ({ generateJsonWithGemini: vi.fn() }));

useTestDb();

let alice;
let bob;
let note;

beforeEach(async () => {
  vi.resetAllMocks();
  generateJsonWithGemini.mockResolvedValue({
    cards: [
      { front: "What does an inner join return?", back: "Only rows that match in both tables." },
      { front: "What is a left join?", back: "All rows of the left table, plus matches from the right." },
    ],
  });
  alice = await createUser();
  bob = await createUser();
  note = await createNote(alice.user);
});

const api = (user) => ({
  get: (url) => request(app).get(url).set("Authorization", user.auth),
  post: (url, body) => request(app).post(url).set("Authorization", user.auth).send(body),
  patch: (url, body) => request(app).patch(url).set("Authorization", user.auth).send(body),
  delete: (url) => request(app).delete(url).set("Authorization", user.auth),
});

// A card whose next review is `minutes` from now (negative: overdue)
function cardDueIn(minutes, fields = {}) {
  return Flashcard.create({
    user: alice.user._id,
    note: note._id,
    front: `Question ${Math.random()}`,
    back: "Answer",
    origin: "manual",
    review: { dueAt: new Date(Date.now() + minutes * 60_000) },
    ...fields,
  });
}

describe("making flashcards", () => {
  it("the AI writes cards from the note's notes", async () => {
    const res = await api(alice).post(`/api/notes/${note._id}/flashcards/generate`);

    expect(res.status).toBe(201);
    expect(res.body.cards).toHaveLength(2);
    expect(res.body.cards[0]).toMatchObject({ front: "What does an inner join return?", origin: "ai" });
    expect(res.body.cards[0].review).toMatchObject({ repetitions: 0, ease: 2.5 }); // new: due now

    const [aiRequest] = generateJsonWithGemini.mock.calls[0];
    expect(aiRequest.schema).toBe(FlashcardsSchema);
    expect(aiRequest.prompt).toContain("An intro to joins."); // the note's summary
    expect(await Usage.countDocuments({ user: alice.user._id, action: "flashcards" })).toBe(1);
  });

  it("doesn't repeat questions the note already has, ignoring case and punctuation", async () => {
    await api(alice).post(`/api/notes/${note._id}/flashcards/generate`);
    generateJsonWithGemini.mockResolvedValue({
      cards: [
        { front: "what does an INNER join return", back: "Same question again" },
        { front: "What is a cross join?", back: "Every pair of rows." },
        { front: "What is a cross join?", back: "Asked twice in one answer" },
        { front: "   ", back: "No question" },
      ],
    });

    const res = await api(alice).post(`/api/notes/${note._id}/flashcards/generate`);

    expect(res.body.cards.map((c) => c.front)).toEqual(["What is a cross join?"]);
    // The AI was also told which questions exist
    expect(generateJsonWithGemini.mock.calls[1][0].prompt).toContain("- What does an inner join return?");
  });

  it("needs notes to work from", async () => {
    const empty = await createNote(alice.user, { notes: undefined });
    const res = await api(alice).post(`/api/notes/${empty._id}/flashcards/generate`);
    expect(res.status).toBe(400);
    expect(generateJsonWithGemini).not.toHaveBeenCalled();
  });

  it("the student can write, edit and delete their own cards", async () => {
    const created = await api(alice).post(`/api/notes/${note._id}/flashcards`, {
      front: " What is 2NF? ",
      back: "No partial dependencies.",
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ front: "What is 2NF?", origin: "manual" });

    const edited = await api(alice).patch(`/api/flashcards/${created.body._id}`, { back: "Second normal form." });
    expect(edited.body).toMatchObject({ front: "What is 2NF?", back: "Second normal form." });

    expect((await api(alice).delete(`/api/flashcards/${created.body._id}`)).status).toBe(204);
    expect(await Flashcard.countDocuments()).toBe(0);
  });

  it.each([
    [{ front: "", back: "x" }, /can't be empty/],
    [{ front: "x".repeat(501), back: "x" }, /500 characters/],
    [{ front: "Q", back: "A", review: { dueAt: 0 } }, /Unrecognized key/],
  ])("rejects the card %j", async (body, message) => {
    const res = await api(alice).post(`/api/notes/${note._id}/flashcards`, body);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
  });

  it("keeps other users out of a note's cards", async () => {
    const card = await cardDueIn(-1);
    expect((await api(bob).get(`/api/notes/${note._id}/flashcards`)).status).toBe(404);
    expect((await api(bob).post(`/api/notes/${note._id}/flashcards/generate`)).status).toBe(404);
    expect((await api(bob).patch(`/api/flashcards/${card._id}`, { back: "hacked" })).status).toBe(404);
    expect((await api(bob).post(`/api/flashcards/${card._id}/review`, { grade: "easy" })).status).toBe(404);
    expect((await api(bob).delete(`/api/flashcards/${card._id}`)).status).toBe(404);
  });

  it("are deleted with their note", async () => {
    await cardDueIn(-1);
    await api(alice).delete(`/api/notes/${note._id}`).expect(204);
    expect(await Flashcard.countDocuments()).toBe(0);
  });
});

describe("studying", () => {
  it("lists the cards due now, most overdue first, with what each button would do", async () => {
    const later = await cardDueIn(-5);
    const first = await cardDueIn(-60);
    const notYet = await cardDueIn(60);
    await Flashcard.create({ user: bob.user._id, note: note._id, front: "Bob's", back: "x", origin: "manual" });

    const res = await api(alice).get("/api/flashcards/due");

    expect(res.status).toBe(200);
    expect(res.body.cards.map((c) => c._id)).toEqual([String(first._id), String(later._id)]);
    expect(res.body.due).toBe(2);
    expect(new Date(res.body.nextDueAt)).toEqual(notYet.review.dueAt);
    expect(res.body.cards[0].note).toEqual({ _id: String(note._id), title: "Lecture 1" });
    expect(res.body.cards[0].nextIntervals).toEqual({ again: "10 min", hard: "1 day", good: "1 day", easy: "1 day" });
  });

  it("can be limited to one note", async () => {
    await cardDueIn(-1);
    const other = await createNote(alice.user);
    await cardDueIn(-1, { note: other._id });

    const res = await api(alice).get(`/api/flashcards/due?noteId=${other._id}`);
    expect(res.body.due).toBe(1);
  });

  it("schedules the next review from the grade (SM-2)", async () => {
    const card = await cardDueIn(-1);

    const good = await api(alice).post(`/api/flashcards/${card._id}/review`, { grade: "good" });
    expect(good.status).toBe(200);
    expect(good.body.review).toMatchObject({ repetitions: 1, interval: 1, count: 1 });
    const inOneDay = new Date(good.body.review.dueAt) - Date.now();
    expect(Math.round(inOneDay / 3_600_000)).toBe(24);

    const forgot = await api(alice).post(`/api/flashcards/${card._id}/review`, { grade: "again" });
    expect(forgot.body.review).toMatchObject({ repetitions: 0, lapses: 1, count: 2 });
  });

  it("applies only one of two grades sent at the same moment (double click, two tabs)", async () => {
    const card = await cardDueIn(-1);

    // Make the two requests really overlap: each one waits at the save until both have
    // read the card. Left to chance, a slow machine (CI) can finish the first request
    // before the second starts, and then the second grade is rightly accepted.
    const save = Flashcard.findOneAndUpdate.bind(Flashcard);
    let bothRead;
    const barrier = new Promise((resolve) => (bothRead = resolve));
    let arrived = 0;
    const spy = vi.spyOn(Flashcard, "findOneAndUpdate").mockImplementation(async (...args) => {
      if (++arrived === 2) bothRead();
      await barrier;
      return save(...args);
    });

    let results;
    try {
      results = await Promise.all([
        api(alice).post(`/api/flashcards/${card._id}/review`, { grade: "good" }),
        api(alice).post(`/api/flashcards/${card._id}/review`, { grade: "easy" }),
      ]);
    } finally {
      spy.mockRestore();
    }

    expect(arrived).toBe(2);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await Flashcard.findById(card._id)).review.count).toBe(1);
  });

  it("rejects an unknown grade", async () => {
    const card = await cardDueIn(-1);
    const res = await api(alice).post(`/api/flashcards/${card._id}/review`, { grade: "perfect" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/again, hard, good or easy/);
  });
});
