import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { isShuttingDown } from "./utils/shutdown.js";
import { notFound, errorHandler } from "./middleware/error.middleware.js";
import authRoutes from "./routes/auth.routes.js";
import noteRoutes from "./routes/note.routes.js";
import uploadRoutes from "./routes/upload.routes.js";
import askRoutes from "./routes/ask.routes.js";
import flashcardRoutes from "./routes/flashcard.routes.js";
import sharedRoutes from "./routes/shared.routes.js";
import { requireAuth } from "./middleware/auth.middleware.js";

const app = express();

// Behind a hosting proxy (Render etc.), trust its X-Forwarded-For header so the
// login rate limit sees each visitor's real IP instead of the proxy's
if (env.trustProxy) app.set("trust proxy", 1);

const REQUEST_ID = /^[\w-]{1,64}$/;

// Middleware
app.use(helmet()); // standard security headers (no MIME sniffing, no framing, ...)
app.use(cors({ origin: env.clientUrl, exposedHeaders: ["X-Request-Id"] }));
// One log line per request (method, URL, status, time taken), tagged with a request id.
// The id is sent back as X-Request-Id, so an error a user reports can be found in the logs.
app.use(
  pinoHttp({
    logger,
    genReqId: (req, res) => {
      const incoming = req.headers["x-request-id"];
      const id = typeof incoming === "string" && REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
      res.setHeader("X-Request-Id", id);
      return id;
    },
    customLogLevel: (req, res, err) => {
      if (err || res.statusCode >= 500) return "error";
      if (res.statusCode >= 400) return "warn";
      return "info";
    },
    autoLogging: { ignore: (req) => req.url === "/api/health" },
    // Keep request lines short, and never log the Authorization header (login token)
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
    customProps: (req) => (req.userId ? { userId: req.userId } : {}),
  }),
);
app.use(express.json({ limit: "5mb" }));

// Routes
// For the host's health checks. 503 while shutting down, so no new traffic is sent here.
app.get("/api/health", (req, res) => {
  if (isShuttingDown()) return res.status(503).json({ status: "shutting down" });
  res.json({ status: "ok" });
});
app.use("/api/auth", authRoutes);
// Everything about notes requires a logged-in user
app.use("/api/notes", requireAuth, noteRoutes);
app.use("/api/upload", requireAuth, uploadRoutes);
app.use("/api/flashcards", requireAuth, flashcardRoutes);
app.use("/api/shared", sharedRoutes); // public: anyone with a share link
app.use(["/api/ask", "/api/search"], requireAuth); // only these two paths need the login check here
app.use("/api", askRoutes);

// Error handling
app.use(notFound);
app.use(errorHandler);

export default app;
