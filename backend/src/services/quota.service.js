import { env } from "../config/env.js";
import { Usage } from "../models/Usage.js";
import { User } from "../models/User.js";
import { ApiError } from "../utils/ApiError.js";

const DAY_MS = 24 * 60 * 60 * 1000;

// Separate daily allowances: recordings (speech-to-text + notes) and questions.
// Demo accounts (no sign-up needed) get smaller ones.
const QUOTAS = {
  // Flashcard generation is an AI job too, so it shares the recordings allowance
  job: {
    actions: ["upload", "youtube", "live", "regenerate", "flashcards"],
    limit: (demo) => (demo ? env.demoDailyJobLimit : env.dailyJobLimit),
    unit: "recordings and AI jobs",
  },
  ask: {
    actions: ["ask"],
    limit: (demo) => (demo ? env.demoDailyAskLimit : env.dailyAskLimit),
    unit: "questions",
  },
};

// Records one job for the user, or throws a 429 if they've used up today's limit.
// action: "upload" | "youtube" | "live" | "regenerate" | "flashcards"
export function useDailyJob(userId, action) {
  return useDaily(QUOTAS.job, userId, action);
}

// Records one question to "Ask your notes", or throws a 429 past today's limit
export function useDailyQuestion(userId) {
  return useDaily(QUOTAS.ask, userId, "ask");
}

// Call it after the request has been validated, so rejected requests cost nothing.
//
// Record first, then count: two requests arriving at the same moment both see each
// other, so at worst both are refused, but the limit is never exceeded. (Count first,
// then record would let both through.)
async function useDaily(quota, userId, action) {
  const event = await Usage.create({ user: userId, action });
  const since = new Date(Date.now() - DAY_MS);
  const inQuota = { user: userId, action: { $in: quota.actions }, createdAt: { $gt: since } };
  const [used, demo] = await Promise.all([
    Usage.countDocuments(inQuota),
    User.exists({ _id: userId, demoExpiresAt: { $exists: true } }),
  ]);
  const limit = quota.limit(Boolean(demo));
  if (used <= limit) return;

  await Usage.deleteOne({ _id: event._id });
  // The oldest use of the last 24 hours is the next one to expire
  const oldest = await Usage.findOne(inQuota).sort({ createdAt: 1 });
  const waitMs = oldest ? oldest.createdAt.getTime() + DAY_MS - Date.now() : DAY_MS;
  if (demo) {
    throw new ApiError(429, `The demo allows ${limit} ${quota.unit}. Create an account to make more.`);
  }
  throw new ApiError(
    429,
    `Daily limit reached (${limit} ${quota.unit} per 24 hours). Try again in ${formatWait(waitMs)}.`,
  );
}

function formatWait(ms) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.ceil(minutes / 60);
  return `about ${hours} hour${hours === 1 ? "" : "s"}`;
}
