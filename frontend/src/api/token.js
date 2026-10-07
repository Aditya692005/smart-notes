// The login token lives in localStorage so you stay logged in across reloads.
// (try/catch: storage can be unavailable, e.g. in some private-browsing modes)
const KEY = "smartnotes_token";

export function getToken() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setToken(token) {
  try {
    localStorage.setItem(KEY, token);
  } catch {
    // not persisted; still works until the page reloads
  }
}

export function clearToken() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing stored
  }
}

// Called when the server says our token is no longer valid (401):
// forget it and tell the app to show the login page
export function handleExpiredLogin() {
  clearToken();
  window.dispatchEvent(new Event("auth:expired"));
}
