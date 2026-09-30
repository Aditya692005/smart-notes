import { Note } from "../models/Note.js";

// POST /api/notes
export async function createNote(req, res) {
  const { title, sourceType } = req.body;
  const note = await Note.create({ title, sourceType });
  res.status(201).json(note);
}