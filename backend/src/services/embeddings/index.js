import { embedWithGemini } from "./gemini.embeddings.js";

// Vector length. Smaller than the model's maximum (3072): a quarter of the storage and
// faster search, for a small loss in quality. The Atlas vector index uses the same number.
export const EMBEDDING_DIMENSIONS = 768;

const providers = { gemini: embedWithGemini };

// texts -> unit-length vectors (so cosine similarity is a plain dot product).
// options: { taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY", signal? }
export async function embedTexts(texts, { taskType, signal } = {}) {
  if (!texts.length) return [];
  const vectors = await providers.gemini(texts, { taskType, dimensions: EMBEDDING_DIMENSIONS, signal });
  return vectors.map(normalize);
}

// Shortened Gemini vectors aren't unit length; make them so
export function normalize(vector) {
  const length = Math.hypot(...vector);
  return length ? vector.map((x) => x / length) : vector;
}
