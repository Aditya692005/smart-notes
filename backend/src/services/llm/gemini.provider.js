import { GoogleGenAI, ApiError as GeminiApiError } from "@google/genai";
import { z } from "zod";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";
import { StudyNotesSchema, SYSTEM_PROMPT, buildUserMessage } from "./studyNotes.js";
import { logger } from "../../utils/logger.js";

// Free-tier models, best first. If one is overloaded or out of quota, try the next.
// LLM_MODEL in .env (if set) is tried first.
const DEFAULT_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];
const TRY_NEXT_MODEL_ON = [404, 429, 500, 503, 504];

// Gemini accepts plain JSON Schema, minus the "$schema" header
const responseJsonSchema = z.toJSONSchema(StudyNotesSchema);
delete responseJsonSchema.$schema;

let client;
function getClient() {
  if (!env.geminiApiKey) {
    throw new ApiError(500, "GEMINI_API_KEY is not set in backend/.env");
  }
  client ??= new GoogleGenAI({
    apiKey: env.geminiApiKey,
    // One quick retry per model for brief overloads; then we move to the next model
    httpOptions: {
      retryOptions: { attempts: 2, initialDelay: 2, maxDelay: 5, httpStatusCodes: [500, 502, 503, 504] },
    },
  });
  return client;
}

export async function generateWithGemini({ title, transcript }) {
  const models = [...new Set([env.llmModel, ...DEFAULT_MODELS].filter(Boolean))];
  let lastError;

  for (const model of models) {
    try {
      return await generateWithModel(model, { title, transcript });
    } catch (err) {
      lastError = err;
      if (err instanceof GeminiApiError && TRY_NEXT_MODEL_ON.includes(err.status)) {
        logger.warn({ model, status: err.status }, "Gemini model unavailable, trying the next one");
        continue;
      }
      break; // other errors won't be fixed by another model
    }
  }
  throw toApiError(lastError);
}

async function generateWithModel(model, { title, transcript }) {
  const response = await getClient().models.generateContent({
    model,
    contents: buildUserMessage({ title, transcript }),
    config: {
      systemInstruction: SYSTEM_PROMPT,
      responseMimeType: "application/json",
      responseJsonSchema,
      maxOutputTokens: 16384,
    },
  });

  if (response.promptFeedback?.blockReason) {
    throw new ApiError(422, "The AI declined to generate notes for this recording");
  }
  const finishReason = response.candidates?.[0]?.finishReason;
  if (finishReason === "MAX_TOKENS") {
    throw new ApiError(502, "The notes were too long to finish; try a shorter recording");
  }
  if (finishReason && finishReason !== "STOP") {
    throw new ApiError(422, `The AI stopped early (${finishReason})`);
  }

  // Check the answer really matches our shape before saving it
  try {
    return StudyNotesSchema.parse(JSON.parse(response.text ?? ""));
  } catch {
    throw new ApiError(502, "The AI returned notes in an unexpected format");
  }
}

function toApiError(err) {
  if (err instanceof ApiError) return err;
  if (err instanceof GeminiApiError) {
    if (err.status === 429) {
      return new ApiError(503, "Free AI quota reached for now. Wait a minute and try again.");
    }
    if (err.status === 503 || err.status === 500 || err.status === 504) {
      return new ApiError(503, "The free AI models are overloaded right now. Please try again in a few minutes.");
    }
    if (err.status === 400 || err.status === 401 || err.status === 403) {
      return new ApiError(502, `AI service rejected the request (check GEMINI_API_KEY): ${err.message}`);
    }
    return new ApiError(502, `AI service error (${err.status}): ${err.message}`);
  }
  return new ApiError(502, `AI notes failed: ${err.message}`);
}
