import fs from "node:fs/promises";
import mongoose from "mongoose";
import { z } from "zod";
import { Note } from "../models/Note.js";
import { NoteChunk } from "../models/NoteChunk.js";
import { Flashcard } from "../models/Flashcard.js";
import { needsReindex } from "../services/search/reindex.js";
import { ApiError } from "../utils/ApiError.js";
import { validate } from "../utils/validate.js";
import { useDailyJob } from "../services/quota.service.js";

// Every query is limited to the logged-in user's notes (req.userId, set by requireAuth).
// Another user's note id gives 404, exactly like a note that doesn't exist.

const SOURCE_TYPES = {
  upload: ["audio", "video"],
  youtube: ["youtube"],
  live: ["live"],
};

const ListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(200).optional(),
  q: z.string().trim().max(100, "Search text is too long").optional(),
  source: z.enum(["all", ...Object.keys(SOURCE_TYPES)]).default("all"),
});

// GET /api/notes?limit=20&cursor=...&q=joins&source=youtube
// Newest first, one page at a time. The response's nextCursor (null on the last page)
// is passed back as ?cursor= to get the next page.
//
// Cursor instead of ?page=2: with page numbers, a note created while you scroll
// shifts everything down and you see a note twice. The cursor says "continue after
// this exact note", which stays correct however the list changes.
export async function getNotes(req, res) {
  const { limit, cursor, q, source } = validate(ListQuerySchema, req.query);

  const filter = { user: req.userId };
  if (q) filter.title = { $regex: escapeRegex(q), $options: "i" };
  if (source !== "all") filter.sourceType = { $in: SOURCE_TYPES[source] };
  if (cursor) {
    // Notes after the cursor note in (createdAt, _id) order. _id breaks ties
    // between notes created in the same millisecond.
    const { createdAt, id } = decodeCursor(cursor);
    filter.$or = [{ createdAt: { $lt: createdAt } }, { createdAt, _id: { $lt: id } }];
  }

  // One extra, to know whether another page exists
  const found = await Note.find(filter)
    .select("title sourceType status progress createdAt")
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1);

  const notes = found.slice(0, limit);
  const nextCursor = found.length > limit ? encodeCursor(notes.at(-1)) : null;
  res.json({ notes, nextCursor });
}

function encodeCursor(note) {
  return Buffer.from(JSON.stringify([note.createdAt.toISOString(), String(note._id)])).toString("base64url");
}

function decodeCursor(cursor) {
  try {
    const [date, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const createdAt = new Date(date);
    if (!Number.isNaN(createdAt.getTime()) && mongoose.isValidObjectId(id)) {
      return { createdAt, id: new mongoose.Types.ObjectId(String(id)) };
    }
  } catch {
    // falls through to the error below
  }
  throw new ApiError(400, "Invalid cursor");
}

// So a search for "C++" or "(draft)" matches those characters literally
function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// GET /api/notes/:id
export async function getNote(req, res) {
  const { id } = req.params;
  const note = await Note.findOne({ _id: id, user: req.userId });
  if (!note) throw new ApiError(404, "Note not found");
  res.json(note);
}

const text = (max, label) => z.string().max(max, `${label} is too long (max ${max} characters)`);
const list = (label) => z.array(text(1000, `Each ${label} item`)).max(100, `Too many ${label} items`);

// What an edit may change. Strict: unknown fields (e.g. "status" or "user") are
// rejected instead of silently ignored.
const UpdateNoteSchema = z.strictObject({
  title: z.string().trim().min(1, "Title can't be empty").max(200, "Title is too long (max 200 characters)").optional(),
  notes: z
    .strictObject({
      summary: text(5_000, "Summary"),
      markdown: text(100_000, "Notes"),
      keyPoints: list("key point"),
      actionItems: list("action item"),
      keywords: list("keyword"),
    })
    .partial()
    .optional(),
  mindmap: text(50_000, "Mindmap").optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20, "Too many tags").optional(),
  // { "Speaker 1": "Prof. Rao" }; an empty name removes the name
  speakers: z
    .record(z.string().max(20), z.string().trim().max(60, "Speaker names are limited to 60 characters"))
    .refine((names) => Object.keys(names).length <= 50, "Too many speakers")
    .optional(),
});

// PATCH /api/notes/:id -> edit title / notes / mindmap / tags / speaker names
// Only the fields sent are changed: { notes: { summary } } updates the summary and
// keeps the key points, keywords etc. as they are.
export async function updateNote(req, res) {
  const { notes, speakers, ...topLevel } = validate(UpdateNoteSchema, req.body);

  const set = { ...topLevel };
  const unset = {};
  for (const [field, value] of Object.entries(notes ?? {})) {
    set[`notes.${field}`] = value; // MongoDB "dot notation": set one field inside notes
  }
  if (speakers) {
    await checkSpeakers(req, Object.keys(speakers));
    for (const [label, name] of Object.entries(speakers)) {
      if (name) set[`speakerNames.${label}`] = name;
      else unset[`speakerNames.${label}`] = 1;
    }
  }
  if (!Object.keys(set).length && !Object.keys(unset).length) throw new ApiError(400, "Nothing to update");

  // The title and notes are part of what "Ask your notes" searches: rebuild that
  if ("title" in topLevel || notes !== undefined) {
    Object.assign(set, needsReindex().$set);
    Object.assign(unset, needsReindex().$unset);
  }
  const update = {};
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(unset).length) update.$unset = unset;

  const note = await Note.findOneAndUpdate({ _id: req.params.id, user: req.userId }, update, {
    returnDocument: "after",
    runValidators: true,
  });
  if (!note) throw new ApiError(404, "Note not found");
  res.json(note);
}

// Speaker labels must be ones speech-to-text found in this recording
async function checkSpeakers(req, labels) {
  const note = await Note.findOne({ _id: req.params.id, user: req.userId }).select("transcript.segments.speaker").lean();
  if (!note) throw new ApiError(404, "Note not found");
  const found = new Set((note.transcript?.segments ?? []).map((segment) => segment.speaker).filter(Boolean));
  const unknown = labels.find((label) => !found.has(label));
  if (unknown) throw new ApiError(400, `This recording has no speaker called "${unknown}"`);
}

// POST /api/notes/:id/generate -> queue (re)generating notes + mindmap from the transcript
export async function generateNotes(req, res) {
  const note = await Note.findOne({ _id: req.params.id, user: req.userId });
  if (!note) throw new ApiError(404, "Note not found");
  if (!note.transcript?.text) {
    throw new ApiError(400, "This note has no transcript to generate notes from");
  }
  if (!["done", "failed"].includes(note.status)) {
    throw new ApiError(409, "This note is already being processed");
  }
  await useDailyJob(req.userId, "regenerate");

  // A new job: the worker sees the transcript is there and only runs the notes step
  note.status = "queued";
  note.progress = 0;
  note.error = undefined;
  note.attempts = 0;
  note.runAfter = undefined;
  await note.save();
  res.status(202).json(note);
}

// DELETE /api/notes/:id (and its search pieces and flashcards)
export async function deleteNote(req, res) {
  const { id } = req.params;
  const note = await Note.findOneAndDelete({ _id: id, user: req.userId }).select("+filePath");
  if (!note) throw new ApiError(404, "Note not found");
  await Promise.all([NoteChunk.deleteMany({ note: note._id }), Flashcard.deleteMany({ note: note._id })]);
  // A queued upload still has its file on disk
  if (note.filePath) await fs.rm(note.filePath, { force: true });
  res.status(204).end();
}
