import mongoose from "mongoose";

const DAY_SECONDS = 24 * 60 * 60;

// One document per paid job a user starts (upload, YouTube link, live recording,
// regenerate). Used for the daily limit. A separate collection rather than counting
// notes, so deleting a note doesn't give the quota back.
const usageSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  action: { type: String, enum: ["upload", "youtube", "live", "regenerate"], required: true },
  // TTL index: MongoDB deletes each document automatically a day after it was created
  createdAt: { type: Date, default: Date.now, expires: DAY_SECONDS },
});

usageSchema.index({ user: 1, createdAt: 1 });

export const Usage = mongoose.model("Usage", usageSchema);
