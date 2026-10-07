import { request } from "./client.js";
import { getToken, handleExpiredLogin } from "./token.js";

const BASE_URL = import.meta.env.VITE_API_URL;

// Queue a YouTube video; the backend answers right away with the new note
export function submitYoutube(url, title) {
  return request("/api/upload/youtube", {
    method: "POST",
    body: { url, ...(title && { title }) },
  });
}

// Upload an audio/video file. The backend saves it, queues processing and answers
// right away with the new note (status "queued").
// Uses XMLHttpRequest instead of fetch because fetch can't report upload progress.
export function uploadFile(file, title, onProgress) {
  const form = new FormData();
  form.append("media", file);
  if (title) form.append("title", title);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE_URL}/api/upload/file`);
    const token = getToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };

    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // non-JSON response; handled below
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
        if (xhr.status === 401 && token) handleExpiredLogin();
        const err = new Error(data.message || "Upload failed");
        err.status = xhr.status;
        reject(err);
      }
    };
    xhr.onerror = () => reject(new Error("Upload failed: could not reach the server"));

    xhr.send(form);
  });
}
