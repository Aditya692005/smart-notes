import WebSocket from "ws";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";

const LIVE_URL = "wss://api.deepgram.com/v1/listen";

// Opens a live speech-to-text stream. Send it audio chunks (e.g. webm/opus from the
// browser's MediaRecorder); onResult gets { text, isFinal, start, end } as you speak.
// Interim results (isFinal false) may still change; final ones are settled.
export function openLiveTranscription({ language = "en", onResult, onError }) {
  if (!env.deepgramApiKey) {
    throw new ApiError(500, "DEEPGRAM_API_KEY is not set in backend/.env");
  }

  const params = new URLSearchParams({
    model: "nova-3",
    language,
    smart_format: "true",
    interim_results: "true",
    endpointing: "300", // ms of silence that ends a phrase
  });
  const ws = new WebSocket(`${LIVE_URL}?${params}`, {
    headers: { Authorization: `Token ${env.deepgramApiKey}` },
  });

  const pending = []; // audio that arrives before the connection is open
  let lastSent = Date.now();

  ws.on("open", () => {
    for (const chunk of pending) ws.send(chunk);
    pending.length = 0;
  });

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.type !== "Results") return;
    const text = msg.channel?.alternatives?.[0]?.transcript?.trim();
    if (text) {
      onResult({ text, isFinal: msg.is_final, start: msg.start, end: msg.start + msg.duration });
    }
  });

  ws.on("error", (err) => {
    const status = /Unexpected server response: (\d+)/.exec(err.message)?.[1];
    onError(
      new ApiError(
        502,
        status === "401"
          ? "Live transcription rejected the API key (check DEEPGRAM_API_KEY)"
          : `Live transcription failed: ${err.message}`,
      ),
    );
  });

  // Deepgram closes streams that receive nothing for ~10s; keep them alive during pauses
  const keepAlive = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN && Date.now() - lastSent > 5000) {
      ws.send(JSON.stringify({ type: "KeepAlive" }));
    }
  }, 3000);

  const closed = new Promise((resolve) => {
    ws.on("close", () => {
      clearInterval(keepAlive);
      resolve();
    });
  });

  return {
    send(chunk) {
      lastSent = Date.now();
      if (ws.readyState === WebSocket.OPEN) ws.send(chunk);
      else if (ws.readyState === WebSocket.CONNECTING) pending.push(chunk);
    },

    // Ask Deepgram to finish the last words, wait for them, then close
    async finish() {
      if (ws.readyState === WebSocket.CONNECTING) {
        await Promise.race([new Promise((resolve) => ws.once("open", resolve)), closed]);
      }
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "CloseStream" }));
      }
      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 5000))]);
      if (ws.readyState !== WebSocket.CLOSED) ws.terminate();
    },
  };
}
