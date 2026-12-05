import crypto from "node:crypto";
import { z } from "zod";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/ApiError.js";
import { validate } from "../utils/validate.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const TOKEN_FORMAT = /^[\w-]{32}$/; // 24 random bytes in base64url

const ShareSchema = z.strictObject({
  // null: the link works until sharing is stopped
  expiresInDays: z
    .union([z.literal(1), z.literal(7), z.literal(30), z.null()], { error: "Links can last 1, 7 or 30 days, or until you stop sharing" })
    .default(null),
});

// POST /api/notes/:id/share  { expiresInDays? } -> { token, createdAt, expiresAt }
// A new link each time: sharing again makes the previous link stop working.
// The token is the only key: 192 random bits, so it can't be guessed.
export async function shareNote(req, res) {
  const { expiresInDays } = validate(ShareSchema, req.body);
  const now = new Date();
  const share = {
    token: crypto.randomBytes(24).toString("base64url"),
    createdAt: now,
    expiresAt: expiresInDays ? new Date(now.getTime() + expiresInDays * DAY_MS) : undefined,
  };

  const note = await Note.findOneAndUpdate(
    { _id: req.params.id, user: req.userId, status: "done" },
    { $set: { share } },
    { returnDocument: "after" },
  );
  if (!note) {
    const exists = await Note.exists({ _id: req.params.id, user: req.userId });
    throw exists ? new ApiError(409, "Only finished notes can be shared") : new ApiError(404, "Note not found");
  }
  res.status(201).json(note.share);
}

// DELETE /api/notes/:id/share -> the link stops working
export async function stopSharing(req, res) {
  const note = await Note.findOneAndUpdate({ _id: req.params.id, user: req.userId }, { $unset: { share: 1 } });
  if (!note) throw new ApiError(404, "Note not found");
  res.status(204).end();
}

// GET /api/shared/:token  (no login) -> the note, read-only
// Built from an allowlist, so nothing private (owner, upload file name, search and
// job internals, the token itself) can slip out, including fields added later.
export async function getSharedNote(req, res) {
  // Same answer for a malformed, unknown, stopped or expired link: no hints for guessing
  const notFound = new ApiError(404, "This link doesn't work any more, or never did");
  const { token } = req.params;
  if (!TOKEN_FORMAT.test(token)) throw notFound;

  const note = await Note.findOne({
    "share.token": token,
    status: "done",
    $or: [{ "share.expiresAt": { $exists: false } }, { "share.expiresAt": { $gt: new Date() } }],
  })
    .select("title sourceType sourceUrl duration createdAt notes mindmap transcript speakerNames share.expiresAt")
    .lean();
  if (!note) throw notFound;

  // Personal links: don't keep copies in shared caches, and keep them out of search engines
  res.set("Cache-Control", "private, no-store");
  res.set("X-Robots-Tag", "noindex, nofollow");
  res.json({
    title: note.title,
    sourceType: note.sourceType,
    sourceUrl: note.sourceType === "youtube" ? note.sourceUrl : undefined, // uploads: the file name stays private
    duration: note.duration,
    createdAt: note.createdAt,
    notes: note.notes,
    mindmap: note.mindmap,
    transcript: note.transcript && {
      text: note.transcript.text,
      language: note.transcript.language,
      source: note.transcript.source,
      segments: note.transcript.segments,
    },
    speakerNames: note.speakerNames ?? {},
    expiresAt: note.share?.expiresAt,
  });
}
