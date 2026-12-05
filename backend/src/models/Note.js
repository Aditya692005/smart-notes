import mongoose from "mongoose";
import { publishNoteUpdate } from "../events/noteEvents.js";

const segmentSchema = new mongoose.Schema(
  {
    start: Number, // seconds
    end: Number,
    text: String,
    speaker: String,
  },
  { _id: false },
);

const noteSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true, trim: true },
    sourceType: {
      type: String,
      enum: ["live", "audio", "video", "youtube"],
      required: true,
    },
    sourceUrl: String,
    duration: Number,
    status: {
      type: String,
      enum: [
        "recording",
        "queued",
        "extracting",
        "transcribing",
        "summarizing",
        "done",
        "failed",
      ],
      default: "queued",
    },
    progress: { type: Number, default: 0 },
    error: String,

    // Uploaded file waiting to be processed (internal: never sent to clients)
    filePath: { type: String, select: false },

    transcript: {
      text: String,
      language: String,
      // where the text came from: "speech-to-text", "captions" or "auto-captions"
      source: String,
      segments: [segmentSchema],
    },

    notes: {
      summary: String,
      markdown: String,
      keyPoints: [String],
      actionItems: [String],
      keywords: [String],
    },

    mindmap: String, // markdown outline, rendered by markmap
    tags: [String],

    // How long the last processing run took, per step (milliseconds)
    timings: {
      transcriptMs: Number,
      notesMs: Number,
      notesParts: Number, // AI notes written in this many parts (1 = one call; more for long recordings)
      totalMs: Number,
    },
  },
  {
    timestamps: true, // adds createdAt / updatedAt automatically
    toJSON: {
      transform: (doc, ret) => {
        delete ret.filePath;
        return ret;
      },
    },
  },
);

// The notes list: one user's notes, newest first (also used for paging)
noteSchema.index({ user: 1, createdAt: -1, _id: -1 });

// Every save (status/progress changes included) is announced for live updates
noteSchema.post("save", (doc) => publishNoteUpdate(doc));

export const Note = mongoose.model("Note", noteSchema);