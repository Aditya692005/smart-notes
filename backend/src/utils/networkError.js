// Did this fail because the network or a server was briefly unreachable (as opposed to
// a real problem with the request)? Such failures are worth retrying later.
const NETWORK_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
]);
const NETWORK_ERROR_NAMES = new Set(["MongoNetworkError", "MongoNetworkTimeoutError", "MongoServerSelectionError"]);

export function isNetworkError(err) {
  if (!err) return false;
  if (NETWORK_ERROR_NAMES.has(err.name)) return true;
  if (NETWORK_CODES.has(err.code) || NETWORK_CODES.has(err.cause?.code)) return true;
  return err instanceof TypeError && err.message === "fetch failed"; // Node's fetch, no response
}
