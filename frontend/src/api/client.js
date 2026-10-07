const BASE_URL = import.meta.env.VITE_API_URL;

// Generic helper: every API call goes through here
export async function request(path, { method = "GET", body } = {}) {
  const options = { method, headers: {} };

  if (body instanceof FormData) {
    // File uploads: the browser sets the multipart Content-Type (with boundary) itself
    options.body = body;
  } else if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  const res = await fetch(BASE_URL + path, options);

  if (res.status === 204) return null;

  const data = await res.json();

  if (!res.ok) {
    const err = new Error(data.message || "Request failed");
    err.status = res.status;
    throw err;
  }

  return data;
}
