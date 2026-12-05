import { EMBEDDING_DIMENSIONS } from "../../src/services/embeddings/index.js";

// A stand-in for the embedding model: every word adds 1 to one of the 768 slots (picked
// by a hash of the word), so texts that share words point in similar directions.
// Deterministic and offline, which is all the search tests need.
const IGNORED = new Set(
  "a an the is are was were be of to in on at for and or do does did how what why when which who it this that we you i about with from by as".split(
    " ",
  ),
);

export function fakeEmbedding(text) {
  const vector = new Array(EMBEDDING_DIMENSIONS).fill(0);
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (!IGNORED.has(word)) vector[slot(word.replace(/s$/, ""))] += 1; // "joins" ~ "join"
  }
  return vector;
}

// Same signature as the Gemini provider (embedWithGemini)
export async function fakeEmbed(texts) {
  return texts.map(fakeEmbedding);
}

function slot(word) {
  let hash = 0;
  for (const char of word) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return hash % EMBEDDING_DIMENSIONS;
}
