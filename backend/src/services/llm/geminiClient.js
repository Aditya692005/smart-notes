import { GoogleGenAI } from "@google/genai";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";

// One Gemini client for the whole backend (notes, answers and embeddings)
let client;
export function getGeminiClient() {
  if (!env.geminiApiKey) {
    throw new ApiError(500, "GEMINI_API_KEY is not set in backend/.env", { retryable: false });
  }
  client ??= new GoogleGenAI({
    apiKey: env.geminiApiKey,
    // One quick retry for brief overloads; callers handle anything longer
    httpOptions: {
      retryOptions: { attempts: 2, initialDelay: 2, maxDelay: 5, httpStatusCodes: [500, 502, 503, 504] },
    },
  });
  return client;
}
