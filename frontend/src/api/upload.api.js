import { request } from "./client.js";

// Upload an audio/video file; the backend transcribes it and returns the note
export function uploadFile(file, title) {
  const form = new FormData();
  form.append("media", file);
  if (title) form.append("title", title);
  return request("/api/upload/file", { method: "POST", body: form });
}
