import { request } from "./client.js";

// A note's cards: { cards, due }
export const getNoteFlashcards = (noteId) => request(`/api/notes/${noteId}/flashcards`);
// The AI writes cards from the note's notes: { cards: [new cards] }
export const generateFlashcards = (noteId) =>
  request(`/api/notes/${noteId}/flashcards/generate`, { method: "POST" });
export const createFlashcard = (noteId, card) =>
  request(`/api/notes/${noteId}/flashcards`, { method: "POST", body: card });
export const updateFlashcard = (id, changes) => request(`/api/flashcards/${id}`, { method: "PATCH", body: changes });
export const deleteFlashcard = (id) => request(`/api/flashcards/${id}`, { method: "DELETE" });

// Cards to study now: { cards (each with nextIntervals), due, nextDueAt }
export function getDueFlashcards({ noteId, limit } = {}) {
  const params = new URLSearchParams();
  if (noteId) params.set("noteId", noteId);
  if (limit) params.set("limit", limit);
  const query = params.toString();
  return request(`/api/flashcards/due${query ? `?${query}` : ""}`);
}
// grade: "again" | "hard" | "good" | "easy"
export const reviewFlashcard = (id, grade) =>
  request(`/api/flashcards/${id}/review`, { method: "POST", body: { grade } });
