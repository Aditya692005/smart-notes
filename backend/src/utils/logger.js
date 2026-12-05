import pino from "pino";
import { env } from "../config/env.js";

// One logger for the whole backend. Each line is JSON with a level, time and message,
// plus any fields passed in, e.g. logger.info({ noteId }, "Job done").
// Use logger.child({ noteId }) to add the same fields to every line of one job.
export const logger = pino({
  level: env.logLevel,
  // Readable coloured lines locally; plain JSON in production, where log tools parse it
  transport: env.prettyLogs
    ? { target: "pino-pretty", options: { translateTime: "SYS:HH:MM:ss", ignore: "pid,hostname" } }
    : undefined,
});
