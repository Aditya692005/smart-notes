import { ApiError } from "../utils/ApiError.js";
import { isNetworkError } from "../utils/networkError.js";

// A job is tried at most this many times (the first run plus retries). A crash that
// kills the process mid-job also uses up an attempt, so a file that crashes the
// worker every time can't keep it busy forever.
export const MAX_ATTEMPTS = 4;

const BASE_DELAY_MS = 30_000; // 30 s, then 60 s, 120 s...
const MAX_DELAY_MS = 10 * 60_000;

// Exponential backoff with jitter: retries of many jobs that failed together (e.g. the
// AI service was down) spread out instead of all hitting the service at the same moment.
export function retryDelayMs(attempt, random = Math.random) {
  const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (attempt - 1));
  return Math.round(delay * (0.8 + 0.4 * random())); // +-20%
}

// Could running the same job again later succeed?
// - an error that says so itself (err.retryable), e.g. Deepgram answering 503
// - ApiErrors for "busy / out of quota / timed out" (429, 503, 504)
// - network failures (connection reset, DNS, database briefly unreachable)
// Everything else (bad file, private video, video too long, rejected API key) would
// fail the same way again, so the note is marked failed straight away.
export function isRetryable(err) {
  if (typeof err?.retryable === "boolean") return err.retryable;
  if (err instanceof ApiError) return [429, 503, 504].includes(err.statusCode);
  return isNetworkError(err);
}
