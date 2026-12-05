import { openAsBlob } from "node:fs";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";

const LISTEN_URL =
  "https://api.deepgram.com/v1/listen" +
  "?model=nova-3&smart_format=true&utterances=true&diarize=true&detect_language=true";

// Send an MP3 file to Deepgram and return { text, language, duration, segments }
export async function transcribeWithDeepgram(filePath, { signal } = {}) {
  if (!env.deepgramApiKey) {
    throw new Error("DEEPGRAM_API_KEY is not set in backend/.env");
  }

  // A Blob backed by the file on disk: fetch streams it to Deepgram in pieces, so a
  // long recording is never loaded into memory all at once
  const audio = await openAsBlob(filePath, { type: "audio/mpeg" });

  const res = await fetch(LISTEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Token ${env.deepgramApiKey}`,
      "Content-Type": "audio/mpeg",
    },
    body: audio,
    signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = data.err_msg || data.message || res.statusText;
    // Busy or down (429, 5xx) may work later; anything else (bad audio, bad key) won't
    throw new ApiError(502, `Speech-to-text failed (${res.status}): ${reason}`, {
      retryable: res.status === 429 || res.status >= 500,
    });
  }

  const channel = data.results?.channels?.[0];
  const alternative = channel?.alternatives?.[0];

  return {
    text: alternative?.transcript || "",
    language: channel?.detected_language,
    duration: data.metadata?.duration,
    segments: (data.results?.utterances || []).map((u) => ({
      start: u.start,
      end: u.end,
      text: u.transcript,
      speaker: u.speaker === undefined ? undefined : `Speaker ${u.speaker + 1}`,
    })),
  };
}
