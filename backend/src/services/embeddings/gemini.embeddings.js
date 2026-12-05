import { ApiError as GeminiApiError } from "@google/genai";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";
import { isNetworkError } from "../../utils/networkError.js";
import { getGeminiClient } from "../llm/geminiClient.js";

const BATCH_SIZE = 100; // texts per request (the API's limit)

// Texts -> embedding vectors with Gemini. taskType tells the model how the vector will be
// used: "RETRIEVAL_DOCUMENT" for stored passages, "RETRIEVAL_QUERY" for a question.
export async function embedWithGemini(texts, { taskType, dimensions, signal }) {
  const vectors = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    let response;
    try {
      response = await getGeminiClient().models.embedContent({
        model: env.embeddingModel,
        contents: batch,
        config: { taskType, outputDimensionality: dimensions, abortSignal: signal },
      });
    } catch (err) {
      throw toApiError(err);
    }
    const embeddings = response.embeddings ?? [];
    if (embeddings.length !== batch.length || embeddings.some((e) => e.values?.length !== dimensions)) {
      throw new ApiError(502, "The embedding service returned an unexpected answer", { retryable: true });
    }
    vectors.push(...embeddings.map((e) => e.values));
  }
  return vectors;
}

function toApiError(err) {
  if (err instanceof ApiError || err?.name === "AbortError") return err;
  if (err instanceof GeminiApiError) {
    const busy = err.status === 429 || err.status >= 500;
    return new ApiError(busy ? 503 : 502, `Embedding service error (${err.status}): ${err.message}`, {
      retryable: busy,
    });
  }
  return new ApiError(502, `Embedding failed: ${err.message}`, { retryable: isNetworkError(err) });
}
