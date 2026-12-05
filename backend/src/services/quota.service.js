import { env } from "../config/env.js";
import { Usage } from "../models/Usage.js";
import { ApiError } from "../utils/ApiError.js";

const DAY_MS = 24 * 60 * 60 * 1000;

// Records one job for the user, or throws a 429 if they've used up today's limit.
// Call it after the request has been validated, so rejected requests cost nothing.
//
// Record first, then count: two requests arriving at the same moment both see each
// other, so at worst both are refused, but the limit is never exceeded. (Count first,
// then record would let both through.)
export async function useDailyJob(userId, action) {
  const event = await Usage.create({ user: userId, action });
  const since = new Date(Date.now() - DAY_MS);
  const used = await Usage.countDocuments({ user: userId, createdAt: { $gt: since } });
  if (used <= env.dailyJobLimit) return;

  await Usage.deleteOne({ _id: event._id });
  // The oldest job of the last 24 hours is the next one to expire
  const oldest = await Usage.findOne({ user: userId, createdAt: { $gt: since } }).sort({ createdAt: 1 });
  const waitMs = oldest ? oldest.createdAt.getTime() + DAY_MS - Date.now() : DAY_MS;
  throw new ApiError(
    429,
    `Daily limit reached (${env.dailyJobLimit} recordings per 24 hours). Try again in ${formatWait(waitMs)}.`,
  );
}

function formatWait(ms) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.ceil(minutes / 60);
  return `about ${hours} hour${hours === 1 ? "" : "s"}`;
}
