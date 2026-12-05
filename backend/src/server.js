import http from "node:http";
import mongoose from "mongoose";
import { env } from "./config/env.js";
import { connectDB } from "./config/db.js";
import app from "./app.js";
import { attachSockets } from "./sockets/index.js";
import { stopAllRecordings } from "./sockets/live.socket.js";
import { startNoteUpdates } from "./events/noteUpdates.js";
import { ensureSearchIndexes } from "./services/search/atlasIndexes.js";
import { startWorker, stopWorker } from "./jobs/worker.js";
import { onShutdown } from "./utils/shutdown.js";
import { logger } from "./utils/logger.js";

// The API: Express + Socket.IO (live updates and live recording).
// It also runs the background worker, unless RUN_WORKER=false (then run `npm run worker`
// as a separate process; see src/worker.js).
async function start() {
  try {
    await connectDB();

    // One HTTP server shared by Express (API) and Socket.IO (live updates)
    const server = http.createServer(app);
    const io = attachSockets(server);

    // "Ask your notes": create the Atlas Search indexes if missing (local search until ready)
    const engine = await ensureSearchIndexes();
    logger.info({ engine }, "Search engine");

    // Note changes, from whichever process made them, pushed to the owners' browsers
    const noteUpdates = startNoteUpdates();
    await noteUpdates.ready;

    server.listen(env.port, () => {
      logger.info(`Server running on http://localhost:${env.port}`);
    });

    if (env.runWorker) await startWorker();

    onShutdown(
      async () => {
        // 1. Stop taking new jobs; running ones get time to finish
        const workerStopped = env.runWorker ? stopWorker() : Promise.resolve();
        // 2. End live recordings (keeping what was said) and close connections;
        //    browsers reconnect to the new instance by themselves
        await stopAllRecordings();
        await new Promise((resolve) => io.close(() => resolve()));
        // 3. Wait for the jobs (or for them to be handed back to the queue)
        await workerStopped;
        await noteUpdates.close();
        await mongoose.disconnect();
      },
      { timeoutMs: env.shutdownGraceMs + 8_000 }, // the steps after the grace period take a few seconds
    );
  } catch (err) {
    logger.fatal({ err }, "Failed to start server");
    process.exit(1);
  }
}

start();
