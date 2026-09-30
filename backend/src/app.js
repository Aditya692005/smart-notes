import express from "express";
import { env } from "./config/env.js";
import cors from "cors";
import { notFound, errorHandler } from "./middleware/error.middleware.js";
import noteRoutes from "./routes/note.routes.js";

const app = express();

// Middleware
app.use(cors({ origin: env.clientUrl }));
app.use(express.json({ limit: "5mb" }));

// Routes
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});
app.use("/api/notes", noteRoutes);

// Error handling
app.use(notFound);
app.use(errorHandler);

export default app;
