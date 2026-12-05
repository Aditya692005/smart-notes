import mongoose from "mongoose";
import { env } from "./config/env.js";
import { connectDB } from "./config/db.js";
import { startWorker, stopWorker } from "./jobs/worker.js";
import { onShutdown } from "./utils/shutdown.js";
import { logger } from "./utils/logger.js";

// The background worker on its own, without the API: `npm run worker`.
// Use it with RUN_WORKER=false on the API to scale them separately: run as many worker
// processes as you like; they share the queue in MongoDB safely (see jobs/worker.js).
// Uploaded files are kept on local disk until processed, so workers must run on the
// same machine (or share the upload folder) as the API.
async function start() {
  try {
    await connectDB();
    await startWorker();
    onShutdown(
      async () => {
        await stopWorker();
        await mongoose.disconnect();
      },
      { timeoutMs: env.shutdownGraceMs + 8_000 }, // the steps after the grace period take a few seconds
    );
  } catch (err) {
    logger.fatal({ err }, "Failed to start worker");
    process.exit(1);
  }
}

start();
