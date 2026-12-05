import { rateLimit } from "express-rate-limit";

const MINUTE = 60 * 1000;

// Slows down password guessing: 20 attempts per 15 minutes per IP address
export const authLimiter = rateLimit({
  windowMs: 15 * MINUTE,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts, please try again in a few minutes" },
});

// Short-term brake on uploads, YouTube links and regenerations, per logged-in user
// (use after requireAuth). The daily limit (quota.service.js) caps the total; this
// stops bursts, e.g. a script sending 100 MB uploads in a loop.
export const jobLimiter = rateLimit({
  windowMs: 10 * MINUTE,
  limit: 10,
  keyGenerator: (req) => req.userId,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests. Please wait a few minutes and try again." },
});
