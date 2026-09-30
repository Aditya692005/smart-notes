import { Note } from "../models/Note.js";
import { ApiError } from "../utils/ApiError.js";

// POST /api/notes
export async function createNote(req, res) {
  const { title, sourceType } = req.body;
  const note = await Note.create({ title, sourceType });
  res.status(201).json(note);
}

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

// DELETE /api/notes/:id
export async function deleteNote(req, res) {
  const { id } = req.params;
  const note = await Note.findByIdAndDelete(id);
  if (!note) throw new ApiError(404, "Note not found");
  res.status(204).end();
}
