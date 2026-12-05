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

// "Try the demo" creates an account without signing up: 5 per hour per IP address
export const demoLimiter = rateLimit({
  windowMs: 60 * MINUTE,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skipFailedRequests: true, // only accounts actually made count
  message: { message: "Too many demo accounts from this network. Please try again later." },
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

// Short-term brake on "Ask your notes", per logged-in user (the daily limit caps the total)
export const askLimiter = rateLimit({
  windowMs: 10 * MINUTE,
  limit: 30,
  keyGenerator: (req) => req.userId,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many questions in a short time. Please wait a few minutes." },
});

// Shared links are public: limit per IP address (also makes guessing links pointless)
export const publicLimiter = rateLimit({
  windowMs: 15 * MINUTE,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests, please try again in a few minutes" },
});
