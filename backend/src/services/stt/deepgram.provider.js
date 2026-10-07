import fs from "node:fs/promises";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";

const LISTEN_URL =
  "https://api.deepgram.com/v1/listen" +
  "?model=nova-3&smart_format=true&utterances=true&diarize=true&detect_language=true";

// Send an MP3 file to Deepgram and return { text, language, duration, segments }
export async function transcribeWithDeepgram(filePath) {
  if (!env.deepgramApiKey) {
    throw new Error("DEEPGRAM_API_KEY is not set in backend/.env");
  }

  const audio = await fs.readFile(filePath);

  const res = await fetch(LISTEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Token ${env.deepgramApiKey}`,
      "Content-Type": "audio/mpeg",
    },
    body: audio,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = data.err_msg || data.message || res.statusText;
    throw new ApiError(502, `Speech-to-text failed (${res.status}): ${reason}`);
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
