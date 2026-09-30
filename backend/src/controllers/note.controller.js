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
