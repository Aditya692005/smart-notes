import crypto from "node:crypto";
import { splitTranscript } from "../llm/chunking.js";

// About a minute and a half of speech: small enough that a match points at one moment
// in the recording, big enough to carry a whole thought
const TRANSCRIPT_CHUNK_CHARS = 1200;
const MAX_CHUNKS_PER_NOTE = 400; // very long recordings get bigger pieces instead

// A note -> the pieces that are embedded and searched:
// - one "summary" piece: title, summary, key points, action items and keywords (for
//   questions about the whole recording, e.g. "what was the homework?")
// - "transcript" pieces with the time range they cover (for detailed questions, and so
//   answers can cite the exact moment)
// Returns [{ kind, order, text, start?, end? }]
export function buildChunks(note) {
  const chunks = [];

  const summary = summaryText(note);
  if (summary) chunks.push({ kind: "summary", text: summary });

  const transcript = note.transcript ?? {};
  const textLength = transcript.text?.length ?? 0;
  const maxChars = Math.max(TRANSCRIPT_CHUNK_CHARS, Math.ceil(textLength / MAX_CHUNKS_PER_NOTE));
  const parts = splitTranscript({ text: transcript.text ?? "", segments: transcript.segments ?? [] }, { maxChars });
  for (const part of parts) {
    chunks.push({ kind: "transcript", text: part.text, start: part.start, end: part.end });
  }

  return chunks.map((chunk, order) => ({ ...chunk, order }));
}

function summaryText(note) {
  const notes = note.notes ?? {};
  const list = (label, items) => (items?.length ? `${label}:\n${items.map((item) => `- ${item}`).join("\n")}` : "");
  const body = [
    notes.summary,
    list("Key points", notes.keyPoints),
    list("Action items", notes.actionItems),
    notes.keywords?.length ? `Keywords: ${notes.keywords.join(", ")}` : "",
  ].filter(Boolean);
  return body.length ? [`Title: ${note.title}`, ...body].join("\n") : "";
}

// Fingerprint of a piece: the same text embedded by the same model gives the same vector,
// so re-indexing a note only embeds the pieces that changed
export function chunkHash(model, text) {
  return crypto.createHash("sha256").update(`${model}\n${text}`).digest("base64url");
}
