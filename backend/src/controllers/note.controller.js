import fs from "node:fs/promises";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/ApiError.js";
import { wakeWorker } from "../jobs/worker.js";

// GET /api/notes
export async function getNotes(req, res) {
  const notes = await Note.find()
    .select("title sourceType status progress createdAt")
    .sort({ createdAt: -1 });
  res.json(notes);
}

// GET /api/notes/:id
export async function getNote(req, res) {
  const { id } = req.params;
  const note = await Note.findById(id);
  if (!note) throw new ApiError(404, "Note not found");
  res.json(note);
}

// PATCH /api/notes/:id
export async function updateNote(req, res) {
  const { id } = req.params;
  const { title, notes, tags } = req.body;
  const note = await Note.findByIdAndUpdate(
    id,
    { title, notes, tags },
    { returnDocument: "after", runValidators: true },
  );
  if (!note) throw new ApiError(404, "Note not found");
  res.json(note);
}

// POST /api/notes/:id/generate -> queue (re)generating notes + mindmap from the transcript
export async function generateNotes(req, res) {
  const note = await Note.findById(req.params.id);
  if (!note) throw new ApiError(404, "Note not found");
  if (!note.transcript?.text) {
    throw new ApiError(400, "This note has no transcript to generate notes from");
  }
  if (!["done", "failed"].includes(note.status)) {
    throw new ApiError(409, "This note is already being processed");
  }

  // The worker sees the transcript is there and only runs the notes step
  note.status = "queued";
  note.progress = 0;
  note.error = undefined;
  await note.save();
  wakeWorker();
  res.status(202).json(note);
}

// DELETE /api/notes/:id
export async function deleteNote(req, res) {
  const { id } = req.params;
  const note = await Note.findByIdAndDelete(id).select("+filePath");
  if (!note) throw new ApiError(404, "Note not found");
  // A queued upload still has its file on disk
  if (note.filePath) await fs.rm(note.filePath, { force: true });
  res.status(204).end();
}
