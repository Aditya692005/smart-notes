import express from "express";
import { env } from "./config/env.js";
import cors from "cors";

const app = express();

app.use(cors({ origin: env.clientUrl }));
app.use(express.json({ limit: "5mb" }));

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

export default app;
