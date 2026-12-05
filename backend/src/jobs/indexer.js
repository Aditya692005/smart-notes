import crypto from "node:crypto";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { Note } from "../models/Note.js";
import { NoteChunk } from "../models/NoteChunk.js";
import { logger } from "../utils/logger.js";
import { embedTexts } from "../services/embeddings/index.js";
import { buildChunks, chunkHash } from "../services/search/chunks.js";
import { needsReindex } from "../services/search/reindex.js";
import { isRetryable, retryDelayMs } from "./retry.js";

// Keeps every finished note searchable for "Ask your notes": splits it into pieces,
// embeds them and stores them (NoteChunk). Runs next to the worker, one note at a time,
// which keeps embedding requests gentle on the free tier.
//
// A note needs indexing when it has never been indexed (this includes notes from before
// this feature), when its notes were (re)written or edited (status "pending"), or when
// the embedding model changed. Claiming works like the job queue: an atomic update puts
// a token on the note; the result is only saved while that token is still there.

const LOCK_MS = 10 * 60_000; // a crashed indexer's note is picked up again after this
export const MAX_INDEX_ATTEMPTS = 5;

let busy = false;
let wakeAgain = false;
let stopping = false;
let current = null; // { noteId, token, done }

class NoteChangedError extends Error {}

// On startup. Notes whose indexing failed get one more try: failures that aren't
// temporary are usually settings (API key, model name), and fixing those needs a restart.
export async function startIndexer() {
  stopping = false;
  const { modifiedCount } = await Note.updateMany({ "searchIndex.status": "failed" }, needsReindex(), {
    timestamps: false,
  }).catch(() => ({ modifiedCount: 0 }));
  if (modifiedCount) logger.info({ notes: modifiedCount }, "Retrying notes whose search indexing failed");
  wakeIndexer();
}

// Indexes waiting notes, if it isn't already doing so. Safe to call any number of times.
export function wakeIndexer() {
  if (stopping) return;
  if (busy) {
    wakeAgain = true;
    return;
  }
  run();
}

async function run() {
  busy = true;
  try {
    while (!stopping) {
      const note = await claimNote();
      if (!note) break;
      current = { noteId: String(note._id), token: note.searchIndex.token };
      current.done = indexNote(note);
      await current.done;
      current = null;
    }
  } catch (err) {
    logger.error({ err }, "Indexer could not claim a note");
  } finally {
    busy = false;
    if (wakeAgain) {
      wakeAgain = false;
      wakeIndexer();
    }
  }
}

function claimNote() {
  const now = new Date();
  return Note.findOneAndUpdate(
    {
      status: "done",
      "transcript.text": { $nin: [null, ""] },
      $or: [
        { "searchIndex.status": { $exists: false } }, // never indexed
        { "searchIndex.status": "pending", "searchIndex.runAfter": { $not: { $gt: now } } },
        { "searchIndex.status": "indexing", "searchIndex.lockedUntil": { $not: { $gte: now } } }, // indexer died
        { "searchIndex.status": "ready", "searchIndex.model": { $ne: env.embeddingModel } }, // model changed
      ],
    },
    {
      $set: {
        "searchIndex.status": "indexing",
        "searchIndex.token": crypto.randomUUID(),
        "searchIndex.lockedUntil": new Date(now.getTime() + LOCK_MS),
      },
      $unset: { "searchIndex.runAfter": 1 },
      $inc: { "searchIndex.attempts": 1 },
    },
    // Most recently changed first, so new notes don't wait behind a backlog.
    // timestamps: false: indexing isn't a change the user made
    { sort: { updatedAt: -1 }, returnDocument: "after", timestamps: false },
  );
}

async function indexNote(note) {
  const { token } = note.searchIndex;
  const log = logger.child({ noteId: String(note._id), task: "index" });
  const started = Date.now();
  const model = env.embeddingModel;

  try {
    const chunks = buildChunks(note);
    const hashes = chunks.map((chunk) => chunkHash(model, chunk.text));

    // Reuse the embeddings of pieces that didn't change (e.g. after renaming a note,
    // only the summary piece is embedded again)
    const known = new Map(
      (await NoteChunk.find({ note: note._id, hash: { $in: hashes } }).select("hash +embedding").lean()).map(
        (chunk) => [chunk.hash, chunk.embedding],
      ),
    );
    const newPieces = new Map();
    chunks.forEach((chunk, i) => {
      if (!known.has(hashes[i])) newPieces.set(hashes[i], chunk.text);
    });
    const vectors = await embedTexts([...newPieces.values()], { taskType: "RETRIEVAL_DOCUMENT" });
    [...newPieces.keys()].forEach((hash, i) => known.set(hash, vectors[i]));

    const docs = chunks.map((chunk, i) => ({
      ...chunk,
      user: note.user,
      note: note._id,
      model,
      hash: hashes[i],
      embedding: known.get(hashes[i]),
    }));
    await replaceChunks(note._id, token, docs, model);
    log.info(
      { chunks: docs.length, embedded: newPieces.size, reused: docs.length - newPieces.size, ms: Date.now() - started },
      "Note indexed for search",
    );
  } catch (err) {
    if (err instanceof NoteChangedError) {
      log.info("Note changed or was deleted while indexing; it will be indexed again if needed");
      return;
    }
    await handleFailure(note, token, err, log);
  }
}

// Swaps the note's old pieces for the new ones in one transaction, so a search sees
// either all old pieces or all new ones, never a mix or duplicates. Only if we still
// hold the note (not edited, regenerated or deleted meanwhile).
async function replaceChunks(noteId, token, docs, model) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const { matchedCount } = await Note.updateOne(
        { _id: noteId, status: "done", "searchIndex.token": token },
        {
          $set: {
            "searchIndex.status": "ready",
            "searchIndex.model": model,
            "searchIndex.chunks": docs.length,
            "searchIndex.indexedAt": new Date(),
            "searchIndex.attempts": 0,
          },
          $unset: { "searchIndex.token": 1, "searchIndex.lockedUntil": 1, "searchIndex.error": 1 },
        },
        { session, timestamps: false },
      );
      if (!matchedCount) throw new NoteChangedError();
      await NoteChunk.deleteMany({ note: noteId }, { session });
      await NoteChunk.insertMany(docs, { session });
    });
  } finally {
    await session.endSession();
  }
}

async function handleFailure(note, token, err, log) {
  const attempts = note.searchIndex.attempts;
  const retry = isRetryable(err) && attempts < MAX_INDEX_ATTEMPTS;
  const delay = retry ? retryDelayMs(attempts) : 0;
  log.warn({ err: err.message, attempts, retryInMs: retry ? delay : undefined }, "Indexing failed");

  await Note.updateOne(
    { _id: note._id, "searchIndex.token": token },
    retry
      ? {
          $set: {
            "searchIndex.status": "pending",
            "searchIndex.error": err.message,
            "searchIndex.runAfter": new Date(Date.now() + delay),
          },
          $unset: { "searchIndex.token": 1, "searchIndex.lockedUntil": 1 },
        }
      : {
          $set: { "searchIndex.status": "failed", "searchIndex.error": err.message },
          $unset: { "searchIndex.token": 1, "searchIndex.lockedUntil": 1, "searchIndex.runAfter": 1 },
        },
    { timestamps: false },
  ).catch((saveErr) => log.error({ err: saveErr }, "Could not save the indexing failure"));

  if (retry) setTimeout(wakeIndexer, delay + 100).unref();
}

// On shutdown: let the current note finish briefly, otherwise hand it back
export async function stopIndexer({ graceMs = 5000 } = {}) {
  stopping = true;
  if (!current) return;
  const { noteId, token, done } = current;
  let timer;
  await Promise.race([done, new Promise((resolve) => (timer = setTimeout(resolve, graceMs)))]);
  clearTimeout(timer);
  if (current?.token === token) {
    await Note.updateOne(
      { _id: noteId, "searchIndex.token": token },
      { $set: { "searchIndex.status": "pending" }, $unset: { "searchIndex.token": 1, "searchIndex.lockedUntil": 1 } },
      { timestamps: false },
    ).catch(() => {});
  }
}
