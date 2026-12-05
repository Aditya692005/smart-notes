import http from "node:http";
import { env } from "./config/env.js";
import { connectDB } from "./config/db.js";
import app from "./app.js";
import { attachSockets } from "./sockets/index.js";
import { startWorker } from "./jobs/worker.js";
import { logger } from "./utils/logger.js";

async function start() {
  try {
    await connectDB();

    // One HTTP server shared by Express (API) and Socket.IO (live updates)
    const server = http.createServer(app);
    attachSockets(server);

    server.listen(env.port, () => {
      logger.info(`Server running on http://localhost:${env.port}`);
    });

    await startWorker();
  } catch (err) {
    logger.fatal({ err }, "Failed to start server");
    process.exit(1);
  }
}

start();
