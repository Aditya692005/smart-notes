import { request } from "./client.js";

export const getNotes = () => request("/api/notes");
export const getNote = (id) => request(`/api/notes/${id}`);
export const createNote = (data) =>
  request("/api/notes", { method: "POST", body: data });
export const updateNote = (id, data) =>
  request(`/api/notes/${id}`, { method: "PATCH", body: data });
export const deleteNote = (id) =>
  request(`/api/notes/${id}`, { method: "DELETE" });
