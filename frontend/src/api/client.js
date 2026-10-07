import { getToken, handleExpiredLogin } from "./token.js";

const BASE_URL = import.meta.env.VITE_API_URL;

// Generic JSON helper: every API call except file uploads goes through here
export async function request(path, { method = "GET", body } = {}) {
  const options = { method, headers: {} };

  const token = getToken();
  if (token) options.headers.Authorization = `Bearer ${token}`;

  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  const res = await fetch(BASE_URL + path, options);

  if (res.status === 204) return null;

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    // Logged in, but the server no longer accepts the token (expired / account gone)
    if (res.status === 401 && token) handleExpiredLogin();
    const err = new Error(data.message || "Request failed");
    err.status = res.status;
    throw err;
  }

  return data;
}
