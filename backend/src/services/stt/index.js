import { env } from "../../config/env.js";
import { transcribeWithDeepgram } from "./deepgram.provider.js";

const providers = {
  deepgram: transcribeWithDeepgram,
};

// The rest of the app only calls transcribe(); the provider is chosen by STT_PROVIDER.
// Returns { text, language, duration, segments: [{ start, end, text, speaker }] }
// options.signal (AbortSignal) cancels the request, e.g. when the note is deleted.
export async function transcribe(filePath, options = {}) {
  const provider = providers[env.sttProvider];
  if (!provider) {
    throw new Error(`Unknown STT_PROVIDER: ${env.sttProvider}`);
  }
  return provider(filePath, options);
}
