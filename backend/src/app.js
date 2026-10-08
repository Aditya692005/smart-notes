import express from "express";
import { env } from "./config/env.js";
import cors from "cors";
import { notFound, errorHandler } from "./middleware/error.middleware.js";
import authRoutes from "./routes/auth.routes.js";
import noteRoutes from "./routes/note.routes.js";
import uploadRoutes from "./routes/upload.routes.js";
import { requireAuth } from "./middleware/auth.middleware.js";

const app = express();

// Behind a hosting proxy (Render etc.), trust its X-Forwarded-For header so the
// login rate limit sees each visitor's real IP instead of the proxy's
if (env.trustProxy) app.set("trust proxy", 1);

// Middleware
app.use(cors({ origin: env.clientUrl }));
app.use(express.json({ limit: "5mb" }));

// Routes
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});
app.use("/api/auth", authRoutes);
// Everything about notes requires a logged-in user
app.use("/api/notes", requireAuth, noteRoutes);
app.use("/api/upload", requireAuth, uploadRoutes);

// Error handling
app.use(notFound);
app.use(errorHandler);

export default app;
