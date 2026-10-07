import { env } from "../../config/env.js";
import { generateWithGemini } from "./gemini.provider.js";

const providers = {
  gemini: generateWithGemini,
};

// The rest of the app only calls this; the provider is chosen by LLM_PROVIDER.
// Returns { summary, markdown, keyPoints, actionItems, keywords, mindmap }
export async function generateStudyNotes({ title, transcript }) {
  const provider = providers[env.llmProvider];
  if (!provider) {
    throw new Error(`Unknown LLM_PROVIDER: ${env.llmProvider}`);
  }
  return provider({ title, transcript });
}
