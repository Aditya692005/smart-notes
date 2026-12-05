import { logger } from "./logger.js";

let shuttingDown = false;

// True once a shutdown has started (the health check then reports 503)
export function isShuttingDown() {
  return shuttingDown;
}

// On SIGTERM (what hosts like Render send before stopping an instance, e.g. on a
// deploy) or SIGINT (Ctrl+C): run `steps` once, then exit. If that takes longer than
// `timeoutMs`, exit anyway. A second Ctrl+C exits immediately.
export function onShutdown(steps, { timeoutMs }) {
  async function shutdown(signal) {
    if (shuttingDown) {
      logger.warn({ signal }, "Second signal, exiting now");
      process.exit(1);
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, "Shutting down gracefully");
    setTimeout(() => {
      logger.error("Shutdown took too long, exiting");
      process.exit(1);
    }, timeoutMs).unref();

    try {
      await steps();
      logger.info("Shutdown complete");
      process.exit(0);
    } catch (err) {
      logger.error({ err }, "Shutdown failed");
      process.exit(1);
    }
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
