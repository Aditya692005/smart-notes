import { request } from "./client.js";

// One page of notes: { notes, nextCursor }. Pass nextCursor back as `cursor` for the
// next page (it's null on the last page).
export function getNotes({ q, source, cursor } = {}) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (source && source !== "all") params.set("source", source);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return request(`/api/notes${query ? `?${query}` : ""}`);
}

export const getNote = (id) => request(`/api/notes/${id}`);
// Only the fields sent are changed, e.g. { notes: { summary } } keeps the key points
export const updateNote = (id, data) =>
  request(`/api/notes/${id}`, { method: "PATCH", body: data });
export const deleteNote = (id) =>
  request(`/api/notes/${id}`, { method: "DELETE" });
export const generateNotes = (id) =>
  request(`/api/notes/${id}/generate`, { method: "POST" });
