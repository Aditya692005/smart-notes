import mongoose from "mongoose";

// A searchable piece of a note: its summary, or ~1200 characters of its transcript with
// the time it covers. "Ask your notes" finds the pieces closest to a question (by
// meaning, with the embedding, and by words, with full-text search) and answers from them.
const noteChunkSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  note: { type: mongoose.Schema.Types.ObjectId, ref: "Note", required: true },
  kind: { type: String, enum: ["summary", "transcript"], required: true },
  order: { type: Number, required: true }, // position within the note
  text: { type: String, required: true },
  start: Number, // seconds into the recording (transcript pieces)
  end: Number,
  // Which model made the embedding, and a fingerprint of model + text: re-indexing a note
  // reuses the embedding of every piece whose fingerprint is unchanged
  model: { type: String, required: true },
  hash: { type: String, required: true },
  embedding: { type: [Number], select: false }, // large: only loaded when needed
});

noteChunkSchema.index({ note: 1, order: 1 });
noteChunkSchema.index({ user: 1, model: 1 });
// Full-text search when Atlas Search isn't available (tests, local MongoDB)
noteChunkSchema.index({ text: "text" });

export const NoteChunk = mongoose.model("NoteChunk", noteChunkSchema);
