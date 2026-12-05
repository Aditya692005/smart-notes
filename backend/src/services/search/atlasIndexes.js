import { env } from "../../config/env.js";
import { NoteChunk } from "../../models/NoteChunk.js";
import { logger } from "../../utils/logger.js";
import { EMBEDDING_DIMENSIONS } from "../embeddings/index.js";

export const VECTOR_INDEX = "chunk_vectors";
export const TEXT_INDEX = "chunk_text";

// Atlas Search indexes on the notechunks collection (2 of the free tier's 3)
export const SEARCH_INDEXES = [
  {
    // Atlas Vector Search: nearest pieces by meaning. Pre-filtering by user (and note,
    // and model) happens inside the index, so one user's search never sees another's notes.
    name: VECTOR_INDEX,
    type: "vectorSearch",
    definition: {
      fields: [
        { type: "vector", path: "embedding", numDimensions: EMBEDDING_DIMENSIONS, similarity: "dotProduct" },
        { type: "filter", path: "user" },
        { type: "filter", path: "note" },
        { type: "filter", path: "model" },
      ],
    },
  },
  {
    // Atlas Search (Lucene, BM25): pieces containing the words, typos tolerated
    name: TEXT_INDEX,
    type: "search",
    definition: {
      mappings: {
        dynamic: false,
        fields: {
          text: { type: "string", analyzer: "lucene.standard" },
          user: { type: "objectId" },
          note: { type: "objectId" },
        },
      },
    },
  },
];

const RECHECK_MS = 30_000; // how often to check whether new indexes have finished building

let atlasReady = false;
let recheckTimer;

// Which search runs right now: "atlas" once both Atlas indexes can be queried, otherwise
// "local" (exact search in the app). SEARCH_ENGINE=atlas|local forces one.
export function searchEngine() {
  if (env.searchEngine === "atlas" || env.searchEngine === "local") return env.searchEngine;
  return atlasReady ? "atlas" : "local";
}

// On startup: create any missing Atlas Search indexes, then check every 30 s until they
// are built (a new index takes about a minute; until then search runs locally).
// On a MongoDB that isn't Atlas this fails harmlessly and search stays local.
export async function ensureSearchIndexes(collection = NoteChunk.collection) {
  if (env.searchEngine === "local") return "local";
  try {
    const existing = await collection.listSearchIndexes().toArray();
    const missing = SEARCH_INDEXES.filter((index) => !existing.some((e) => e.name === index.name));
    for (const index of missing) {
      await collection.createSearchIndex(index);
      logger.info({ index: index.name }, "Created Atlas Search index (it takes about a minute to build)");
    }
    await checkReady(collection);
  } catch (err) {
    logger.warn(
      { err: err.message },
      "Atlas Search isn't available here; using local search (fine for small amounts of data)",
    );
  }
  return searchEngine();
}

async function checkReady(collection) {
  clearTimeout(recheckTimer);
  const indexes = await collection.listSearchIndexes().toArray();
  atlasReady = SEARCH_INDEXES.every((index) => indexes.some((e) => e.name === index.name && e.queryable));
  if (atlasReady) {
    logger.info("Atlas Search indexes are ready");
  } else {
    scheduleRecheck(collection);
  }
}

function scheduleRecheck(collection) {
  recheckTimer = setTimeout(() => checkReady(collection).catch(() => scheduleRecheck(collection)), RECHECK_MS);
  recheckTimer.unref();
}

export function stopCheckingSearchIndexes() {
  clearTimeout(recheckTimer);
}
