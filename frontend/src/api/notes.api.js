import { request } from "./client.js";

export const getNotes = () => request("/api/notes");
export const getNote = (id) => request(`/api/notes/${id}`);
export const updateNote = (id, data) =>
  request(`/api/notes/${id}`, { method: "PATCH", body: data });
export const deleteNote = (id) =>
  request(`/api/notes/${id}`, { method: "DELETE" });
export const generateNotes = (id) =>
  request(`/api/notes/${id}/generate`, { method: "POST" });
