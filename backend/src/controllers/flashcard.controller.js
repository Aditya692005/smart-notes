import { z } from "zod";
import { Note } from "../models/Note.js";
import { Flashcard } from "../models/Flashcard.js";
import { ApiError } from "../utils/ApiError.js";
import { validate } from "../utils/validate.js";
import { useDailyJob } from "../services/quota.service.js";
import { writeFlashcards } from "../services/flashcards/generate.js";
import { GRADES, previewIntervals, review } from "../services/flashcards/sm2.js";

const MAX_CARDS_PER_NOTE = 200;

const front = z.string().trim().min(1, "The question can't be empty").max(500, "Questions are limited to 500 characters");
const back = z.string().trim().min(1, "The answer can't be empty").max(2000, "Answers are limited to 2000 characters");
const CardSchema = z.strictObject({ front, back });
const CardEditSchema = z.strictObject({ front: front.optional(), back: back.optional() });
const ReviewSchema = z.strictObject({
  grade: z.enum(Object.keys(GRADES), { error: "Grade must be again, hard, good or easy" }),
});
const DueQuerySchema = z.object({
  noteId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid note id").optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// Every query is limited to the logged-in user's cards and notes (404 otherwise)
async function findOwnNote(req, noteId = req.params.id) {
  const note = await Note.findOne({ _id: noteId, user: req.userId });
  if (!note) throw new ApiError(404, "Note not found");
  return note;
}

async function findOwnCard(req) {
  const card = await Flashcard.findOne({ _id: req.params.id, user: req.userId });
  if (!card) throw new ApiError(404, "Flashcard not found");
  return card;
}

// GET /api/notes/:id/flashcards -> { cards, due }
export async function listNoteFlashcards(req, res) {
  const note = await findOwnNote(req);
  const cards = await Flashcard.find({ note: note._id }).sort({ createdAt: 1 });
  const now = Date.now();
  res.json({ cards, due: cards.filter((card) => card.review.dueAt.getTime() <= now).length });
}

// POST /api/notes/:id/flashcards  { front, back } -> a card the student wrote
export async function createFlashcard(req, res) {
  const card = validate(CardSchema, req.body);
  const note = await findOwnNote(req);
  if ((await Flashcard.countDocuments({ note: note._id })) >= MAX_CARDS_PER_NOTE) {
    throw new ApiError(400, `A note can have at most ${MAX_CARDS_PER_NOTE} flashcards`);
  }
  const created = await Flashcard.create({ ...card, user: req.userId, note: note._id, origin: "manual" });
  res.status(201).json(created);
}

// POST /api/notes/:id/flashcards/generate -> { cards: [new cards] }
// The AI writes cards from the note's notes, skipping questions the note already has.
export async function generateFlashcards(req, res) {
  const note = await findOwnNote(req);
  if (note.status !== "done" || !(note.notes?.summary || note.notes?.markdown)) {
    throw new ApiError(400, "This note has no notes to make flashcards from yet");
  }
  const existing = await Flashcard.find({ note: note._id }).select("front").lean();
  const room = MAX_CARDS_PER_NOTE - existing.length;
  if (room <= 0) throw new ApiError(400, `A note can have at most ${MAX_CARDS_PER_NOTE} flashcards`);
  await useDailyJob(req.userId, "flashcards");

  const fresh = await writeFlashcards({ note, existingFronts: existing.map((c) => c.front), room });
  const cards = await Flashcard.insertMany(
    fresh.map((card) => ({ ...card, user: req.userId, note: note._id, origin: "ai" })),
  );
  res.status(201).json({ cards });
}

// GET /api/flashcards/due?noteId=&limit= -> { cards, due, nextDueAt }
// Cards to study now (most overdue first), each with what its grade buttons would do.
// nextDueAt: when the next card becomes due, for "come back at ..." once all are done.
export async function getDueFlashcards(req, res) {
  const { noteId, limit } = validate(DueQuerySchema, req.query);
  if (noteId) await findOwnNote(req, noteId);
  const scope = noteId ? { user: req.userId, note: noteId } : { user: req.userId };
  const now = new Date();

  const [cards, due, next] = await Promise.all([
    Flashcard.find({ ...scope, "review.dueAt": { $lte: now } }).sort({ "review.dueAt": 1 }).limit(limit).populate("note", "title"),
    Flashcard.countDocuments({ ...scope, "review.dueAt": { $lte: now } }),
    Flashcard.findOne({ ...scope, "review.dueAt": { $gt: now } }).sort({ "review.dueAt": 1 }).select("review.dueAt"),
  ]);
  res.json({
    cards: cards.map((card) => ({
      ...card.toJSON(),
      note: card.note && { _id: card.note._id, title: card.note.title },
      nextIntervals: previewIntervals(card.review, now),
    })),
    due,
    nextDueAt: next?.review.dueAt ?? null,
  });
}

// PATCH /api/flashcards/:id  { front?, back? }
export async function updateFlashcard(req, res) {
  const changes = validate(CardEditSchema, req.body);
  if (!Object.keys(changes).length) throw new ApiError(400, "Nothing to update");
  const card = await Flashcard.findOneAndUpdate({ _id: req.params.id, user: req.userId }, { $set: changes }, {
    returnDocument: "after",
    runValidators: true,
  });
  if (!card) throw new ApiError(404, "Flashcard not found");
  res.json(card);
}

// DELETE /api/flashcards/:id
export async function deleteFlashcard(req, res) {
  const card = await Flashcard.findOneAndDelete({ _id: req.params.id, user: req.userId });
  if (!card) throw new ApiError(404, "Flashcard not found");
  res.status(204).end();
}

// POST /api/flashcards/:id/review  { grade: "again" | "hard" | "good" | "easy" }
// Saved only if nobody reviewed the card in between (compare-and-set on the review
// count): a double click or a second tab can't apply two grades on top of each other.
export async function reviewFlashcard(req, res) {
  const { grade } = validate(ReviewSchema, req.body);
  const card = await findOwnCard(req);
  const next = review(card.toObject().review, grade);

  const updated = await Flashcard.findOneAndUpdate(
    { _id: card._id, user: req.userId, "review.count": card.review.count },
    { $set: { review: next } },
    { returnDocument: "after" },
  );
  if (!updated) throw new ApiError(409, "This card was just reviewed somewhere else");
  res.json(updated);
}
