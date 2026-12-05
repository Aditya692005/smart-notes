import { z } from "zod";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/ApiError.js";
import { validate } from "../utils/validate.js";
import { useDailyQuestion } from "../services/quota.service.js";
import { askNotes, searchPassages } from "../services/ask/ask.service.js";

const noteIdField = z
  .string()
  .regex(/^[a-f\d]{24}$/i, "Invalid note id")
  .optional();

const AskSchema = z.object({
  question: z
    .string({ error: "Please type a question" })
    .trim()
    .min(3, "Please type a question")
    .max(500, "Questions are limited to 500 characters"),
  noteId: noteIdField,
});

const SearchSchema = z.object({
  q: z.string({ error: "Type something to search for" }).trim().min(2, "Type at least 2 characters").max(200),
  noteId: noteIdField,
});

// A note the user asks about must be theirs (404 otherwise, like everywhere else)
async function checkNote(userId, noteId) {
  if (noteId && !(await Note.exists({ _id: noteId, user: userId }))) {
    throw new ApiError(404, "Note not found");
  }
}

// POST /api/ask  { question, noteId? } -> { answer, answerable, sources }
export async function ask(req, res) {
  const { question, noteId } = validate(AskSchema, req.body);
  await checkNote(req.userId, noteId);
  await useDailyQuestion(req.userId);
  res.json(await askNotes({ userId: req.userId, question, noteId }));
}

// GET /api/search?q=...&noteId=... -> { passages }  (full-text, no AI)
export async function search(req, res) {
  const { q, noteId } = validate(SearchSchema, req.query);
  await checkNote(req.userId, noteId);
  res.json({ passages: await searchPassages({ userId: req.userId, query: q, noteId }) });
}
