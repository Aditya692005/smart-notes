import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.js"],
    // Starts one in-memory MongoDB for the whole run (see the file for details)
    globalSetup: ["tests/globalSetup.js"],
    // Settings the app reads at startup. Tests never talk to Atlas, Deepgram or Gemini:
    // the database is in-memory and the external services are replaced with fakes.
    env: {
      NODE_ENV: "test",
      MONGO_URI: "mongodb://unused-in-tests",
      JWT_SECRET: "test-secret",
      GEMINI_API_KEY: "test-gemini-key",
      DEEPGRAM_API_KEY: "test-deepgram-key",
      LOG_LEVEL: "silent", // keep test output readable
      DAILY_JOB_LIMIT: "5",
      MAX_UPLOAD_MB: "1", // small, so the "file too large" test doesn't need 100 MB
      UPLOAD_DIR: path.join(os.tmpdir(), "smartnotes-test-uploads"),
    },
    testTimeout: 20_000,
    hookTimeout: 120_000, // the first run downloads the MongoDB binary
  },
});
