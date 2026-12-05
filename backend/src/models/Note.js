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
    error: String, // why it failed; while waiting to be retried, why the last try failed

    // Background job bookkeeping (see jobs/worker.js)
    attempts: { type: Number, default: 0 }, // tries so far of the current job
    runAfter: Date, // a retry waits in the queue until this time
    // Held by the process working on the note (or recording it) while it does
    lease: {
      type: new mongoose.Schema({ owner: String, token: String, expiresAt: Date }, { _id: false }),
      select: false,
    },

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

    // Names for the speakers speech-to-text found: { "Speaker 1": "Prof. Rao" }.
    // The segments keep their labels; the names are applied when showing them.
    speakerNames: { type: Map, of: String },

    // Read-only link for anyone who has it: /shared/<token>. Only the owner sees the token.
    share: {
      type: new mongoose.Schema({ token: String, createdAt: Date, expiresAt: Date }, { _id: false }),
      default: undefined,
    },

    // "Ask your notes": the note's searchable pieces (NoteChunk) and whether they are
    // up to date. Kept separate from `status`: a note is usable while it's indexed.
    searchIndex: {
      status: { type: String, enum: ["pending", "indexing", "ready", "failed"] },
      model: String, // embedding model of the current pieces
      chunks: Number,
      indexedAt: Date,
      error: String,
      attempts: Number,
      runAfter: Date, // a retry waits until then
      token: String, // held by the indexer working on it (fencing, like the job lease)
      lockedUntil: Date,
    },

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
        delete ret.lease;
        if (ret.searchIndex) {
          delete ret.searchIndex.token;
          delete ret.searchIndex.lockedUntil;
        }
        return ret;
      },
    },
  },
);

// The notes list: one user's notes, newest first (also used for paging)
noteSchema.index({ user: 1, createdAt: -1, _id: -1 });

// The worker's queries: queued jobs that are due, and running jobs whose lease ran out
noteSchema.index({ status: 1, runAfter: 1 });
noteSchema.index({ status: 1, "lease.expiresAt": 1 });
// Opening a shared link: find the note by its token (only notes that are shared)
noteSchema.index({ "share.token": 1 }, { unique: true, partialFilterExpression: { "share.token": { $exists: true } } });

// The indexer's query: finished notes whose search index needs (re)building
noteSchema.index({ status: 1, "searchIndex.status": 1 });

// Live updates to browsers come from a MongoDB change stream (events/noteUpdates.js),
// so they work whichever process saved the note.

export const Note = mongoose.model("Note", noteSchema);