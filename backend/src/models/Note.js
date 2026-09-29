import mongoose from "mongoose";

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

    transcript: {
      text: String,
      language: String,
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
  },
  { timestamps: true }, // adds createdAt / updatedAt automatically
);

export const Note = mongoose.model("Note", noteSchema);