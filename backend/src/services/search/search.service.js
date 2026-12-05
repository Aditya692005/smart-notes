import mongoose from "mongoose";
import { env } from "../../config/env.js";
import { NoteChunk } from "../../models/NoteChunk.js";
import { logger } from "../../utils/logger.js";
import { searchEngine, TEXT_INDEX, VECTOR_INDEX } from "./atlasIndexes.js";

// Finds a user's note pieces for a question, two ways:
// - by meaning: the pieces whose embeddings are closest to the question's (finds
//   "normalisation" for "how do I remove redundancy from tables?")
// - by words: full-text search (finds exact names, numbers and acronyms that embeddings
//   blur, e.g. "SM-2" or "3NF")
// and merges the two rankings (hybrid search). Every query is filtered by user first.
//
// scope: { userId, noteId? } (noteId: search one note only)

const LOCAL_MAX_CHUNKS = 20_000; // local vector search compares the question with each piece

const objectId = (id) => new mongoose.Types.ObjectId(String(id));

function scopeFilter({ userId, noteId }) {
  return noteId ? { user: objectId(userId), note: objectId(noteId) } : { user: objectId(userId) };
}

// --- By meaning ---------------------------------------------------------------------

export function vectorSearchPipeline({ userId, noteId, vector, limit }) {
  return [
    {
      $vectorSearch: {
        index: VECTOR_INDEX,
        path: "embedding",
        queryVector: vector,
        numCandidates: Math.max(100, limit * 20), // approximate search: look wider, keep the best
        limit,
        filter: { ...scopeFilter({ userId, noteId }), model: env.embeddingModel },
      },
    },
    { $set: { score: { $meta: "vectorSearchScore" } } },
    { $unset: "embedding" },
  ];
}

async function localVectorSearch({ userId, noteId, vector, limit }) {
  const chunks = await NoteChunk.find({ ...scopeFilter({ userId, noteId }), model: env.embeddingModel })
    .select("+embedding")
    .limit(LOCAL_MAX_CHUNKS)
    .lean();
  return chunks
    .map(({ embedding, ...chunk }) => ({ ...chunk, score: dot(embedding, vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// Vectors are unit length, so the dot product is the cosine similarity
function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

export function searchByMeaning(scope) {
  return withFallback(
    "vector",
    () => NoteChunk.aggregate(vectorSearchPipeline(scope)),
    () => localVectorSearch(scope),
  );
}

// --- By words -----------------------------------------------------------------------

export function textSearchPipeline({ userId, noteId, query, limit }) {
  const filter = [{ equals: { path: "user", value: objectId(userId) } }];
  if (noteId) filter.push({ equals: { path: "note", value: objectId(noteId) } });
  return [
    {
      $search: {
        index: TEXT_INDEX,
        compound: {
          must: [{ text: { query, path: "text", fuzzy: { maxEdits: 1, prefixLength: 2 } } }],
          filter,
        },
      },
    },
    { $limit: limit },
    { $set: { score: { $meta: "searchScore" } } },
    { $unset: "embedding" },
  ];
}

function localTextSearch({ userId, noteId, query, limit }) {
  return NoteChunk.find(
    { ...scopeFilter({ userId, noteId }), $text: { $search: query } },
    { score: { $meta: "textScore" } },
  )
    .sort({ score: { $meta: "textScore" } })
    .limit(limit)
    .lean();
}

export function searchByWords(scope) {
  return withFallback(
    "text",
    () => NoteChunk.aggregate(textSearchPipeline(scope)),
    () => localTextSearch(scope),
  );
}

// Atlas when its indexes are ready; local otherwise, or if an Atlas query fails
async function withFallback(kind, atlas, local) {
  if (searchEngine() !== "atlas") return local();
  try {
    return await atlas();
  } catch (err) {
    logger.warn({ err: err.message, kind }, "Atlas search failed, using local search");
    return local();
  }
}

// --- Both ---------------------------------------------------------------------------

// scope: { userId, noteId?, query, vector, limit }
export async function hybridSearch({ limit = 8, ...scope }) {
  const wider = limit * 2; // each side brings more candidates than needed
  const [byMeaning, byWords] = await Promise.all([
    searchByMeaning({ ...scope, limit: wider }),
    searchByWords({ ...scope, limit: wider }),
  ]);
  return fuseRankings({ meaning: byMeaning, words: byWords }, limit);
}

// Reciprocal Rank Fusion: each list gives a piece 1 / (60 + its rank). Uses only the
// order within each list, so the two kinds of score (cosine vs BM25), which aren't
// comparable, never have to be mixed. A piece found both ways rises to the top.
export function fuseRankings(lists, limit, k = 60) {
  const fused = new Map();
  for (const [name, items] of Object.entries(lists)) {
    items.forEach((item, rank) => {
      const id = String(item._id);
      const entry = fused.get(id) ?? { ...item, score: 0, matchedBy: [] };
      entry.score += 1 / (k + rank + 1);
      entry.matchedBy.push(name);
      fused.set(id, entry);
    });
  }
  return [...fused.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}
