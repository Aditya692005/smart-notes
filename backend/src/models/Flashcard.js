import mongoose from "mongoose";

// A question/answer card from a note, studied with spaced repetition (services/flashcards/sm2.js)
const flashcardSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    note: { type: mongoose.Schema.Types.ObjectId, ref: "Note", required: true },
    front: { type: String, required: true, trim: true, maxlength: 500 }, // the question
    back: { type: String, required: true, trim: true, maxlength: 2000 }, // the answer
    origin: { type: String, enum: ["ai", "manual"], required: true },
    // Spaced repetition state; a new card is due straight away
    review: {
      repetitions: { type: Number, default: 0 },
      interval: { type: Number, default: 0 }, // days
      ease: { type: Number, default: 2.5 },
      lapses: { type: Number, default: 0 }, // times forgotten
      count: { type: Number, default: 0 }, // reviews so far
      lastReviewedAt: Date,
      dueAt: { type: Date, default: Date.now },
    },
  },
  { timestamps: true },
);

flashcardSchema.index({ user: 1, "review.dueAt": 1 }); // "what's due for me?"
flashcardSchema.index({ note: 1, createdAt: 1 }); // a note's cards

export const Flashcard = mongoose.model("Flashcard", flashcardSchema);
