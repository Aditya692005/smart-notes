import crypto from "node:crypto";
import fs from "node:fs/promises";
import bcrypt from "bcryptjs";
import { env } from "../../config/env.js";
import { User } from "../../models/User.js";
import { Note } from "../../models/Note.js";
import { NoteChunk } from "../../models/NoteChunk.js";
import { Flashcard } from "../../models/Flashcard.js";
import { Usage } from "../../models/Usage.js";
import { ApiError } from "../../utils/ApiError.js";
import { SAMPLE_NOTES } from "./sampleNotes.js";

// "Try the demo": a visitor gets their own temporary account, filled with sample notes
// and flashcards, without signing up. Each visitor has a separate account, so nobody
// sees (or deletes) what another visitor did. After env.demoHours the account and
// everything in it are deleted.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// Nobody knows the password behind this hash, so a demo account can't be logged into
// with a password; only the token it was created with works.
const NO_PASSWORD = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);

export async function createDemoAccount(now = new Date()) {
  if (!env.demoEnabled) throw new ApiError(404, "The demo isn't available on this server");

  await removeExpiredDemoAccounts(now);
  // Bounds what demo accounts can spend on speech-to-text and AI. A soft limit: two
  // visitors arriving at the same moment can both get in.
  const active = await User.countDocuments({ demoExpiresAt: { $gt: now } });
  if (active >= env.demoMaxAccounts) {
    throw new ApiError(503, "The demo is full right now. Please try again later, or create an account.");
  }

  const user = await User.create({
    name: "Demo visitor",
    email: `demo-${crypto.randomBytes(8).toString("hex")}@demo.invalid`, // .invalid: can never receive mail
    passwordHash: NO_PASSWORD,
    demoExpiresAt: new Date(now.getTime() + env.demoHours * HOUR_MS),
  });
  try {
    await addSampleNotes(user._id, now);
  } catch (err) {
    await deleteAccount(user._id);
    throw err;
  }
  return user;
}

// Copies the sample notes and their flashcards into the account. The notes are marked
// for search indexing, so the indexer embeds them in the background and "Ask your notes"
// works on them a few seconds later.
async function addSampleNotes(userId, now) {
  const at = (hoursAgo) => new Date(now.getTime() - hoursAgo * HOUR_MS);

  const notes = await Note.create(
    SAMPLE_NOTES.map(({ ageHours, flashcards, ...sample }) => ({
      ...sample,
      user: userId,
      status: "done",
      progress: 100,
      searchIndex: { status: "pending", attempts: 0 },
      createdAt: at(ageHours), // spread out, so the list looks like real use
      updatedAt: at(ageHours),
    })),
    { timestamps: false },
  );

  const cards = SAMPLE_NOTES.flatMap((sample, n) =>
    sample.flashcards.map(({ front, back, reviewed }, i) => {
      const createdAt = new Date(notes[n].createdAt.getTime() + (i + 1) * 1000);
      // Some cards were already studied (they come back later); the rest are due now
      const review = reviewed
        ? {
            repetitions: reviewed.repetitions,
            interval: reviewed.interval,
            ease: 2.5,
            lapses: 0,
            count: reviewed.repetitions,
            dueAt: new Date(now.getTime() + reviewed.dueInHours * HOUR_MS),
            lastReviewedAt: new Date(now.getTime() + reviewed.dueInHours * HOUR_MS - reviewed.interval * DAY_MS),
          }
        : { dueAt: createdAt };
      return { user: userId, note: notes[n]._id, front, back, origin: "ai", review, createdAt, updatedAt: createdAt };
    }),
  );
  await Flashcard.create(cards, { timestamps: false });
}

// Deletes demo accounts whose time ran out, with everything in them. Runs when a new
// demo account is made and every hour in the worker. Returns how many were deleted.
export async function removeExpiredDemoAccounts(now = new Date()) {
  const expired = await User.find({ demoExpiresAt: { $lte: now } }).select("_id").limit(100).lean();
  for (const { _id } of expired) await deleteAccount(_id);
  return expired.length;
}

async function deleteAccount(userId) {
  // The account first: its token stops working at once, so nothing new is added meanwhile
  await User.deleteOne({ _id: userId });
  // Queued uploads still have their file on disk. (A job that is running notices its
  // note is gone at the next lease renewal, stops, and removes its own files.)
  const waiting = await Note.find({ user: userId, filePath: { $exists: true } }).select("+filePath").lean();
  await Promise.all([
    Note.deleteMany({ user: userId }),
    NoteChunk.deleteMany({ user: userId }),
    Flashcard.deleteMany({ user: userId }),
    Usage.deleteMany({ user: userId }),
    ...waiting.map((note) => fs.rm(note.filePath, { force: true })),
  ]);
}
