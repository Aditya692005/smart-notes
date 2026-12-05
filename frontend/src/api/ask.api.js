import { request } from "./client.js";

// "Ask your notes": { answer, answerable, sources: [{ number, noteId, noteTitle, kind,
// text, timeRange, url, cited }] }. noteId (optional) limits it to one note.
export const askNotes = ({ question, noteId }) =>
  request("/api/ask", { method: "POST", body: noteId ? { question, noteId } : { question } });

// Full-text search across transcripts: { passages: [...] } (same shape as sources)
export function searchPassages({ q, noteId }) {
  const params = new URLSearchParams({ q });
  if (noteId) params.set("noteId", noteId);
  return request(`/api/search?${params}`);
}
