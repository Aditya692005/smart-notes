import { fileURLToPath } from 'node:url';

const required = ['MONGO_URI', 'JWT_SECRET'];

for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing environment variable: ${key}`);
  }
}

export const env = {
  port: process.env.PORT || 5000,
  mongoUri: process.env.MONGO_URI,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  trustProxy: process.env.TRUST_PROXY === '1', // set to 1 when hosted behind a proxy

  // Logs: JSON in production (for log tools), readable colours locally, nothing in tests
  logLevel: process.env.LOG_LEVEL || 'info',
  prettyLogs: !['production', 'test'].includes(process.env.NODE_ENV),

  // Abuse protection: new notes + regenerations per user in any 24 hours (each one
  // costs speech-to-text and AI quota)
  dailyJobLimit: Number(process.env.DAILY_JOB_LIMIT) || 20,
  // Questions to "Ask your notes" per user in any 24 hours (each costs two AI calls)
  dailyAskLimit: Number(process.env.DAILY_ASK_LIMIT) || 100,

  // "Try the demo": a temporary account with sample notes, deleted after demoHours.
  // Demo accounts get smaller daily limits, since anyone can make one without signing up.
  demoEnabled: process.env.DEMO_ENABLED !== 'false',
  demoHours: Number(process.env.DEMO_HOURS) || 24,
  demoMaxAccounts: Number(process.env.DEMO_MAX_ACCOUNTS) || 100, // demo accounts alive at once
  demoDailyJobLimit: Number(process.env.DEMO_DAILY_JOB_LIMIT) || 3,
  demoDailyAskLimit: Number(process.env.DEMO_DAILY_ASK_LIMIT) || 20,

  // Login tokens
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  // Uploads: temporary media files live in backend/uploads/ (UPLOAD_DIR overrides, e.g. in tests)
  uploadDir: process.env.UPLOAD_DIR || fileURLToPath(new URL('../../uploads', import.meta.url)),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB) || 100,

  // YouTube
  ytdlpPath: process.env.YTDLP_PATH || 'yt-dlp',
  // Optional: path to a cookies.txt of a signed-in (throwaway) YouTube account, for
  // hosts whose addresses YouTube blocks; see the README's Deployment section
  ytdlpCookiesFile: process.env.YTDLP_COOKIES_FILE,
  maxYoutubeMinutes: Number(process.env.MAX_YOUTUBE_MINUTES) || 180,

  // Live microphone recording
  maxLiveMinutes: Number(process.env.MAX_LIVE_MINUTES) || 120,

  // Speech-to-text
  sttProvider: process.env.STT_PROVIDER || 'deepgram',
  deepgramApiKey: process.env.DEEPGRAM_API_KEY,

  // AI notes + mindmap
  llmProvider: process.env.LLM_PROVIDER || 'gemini',
  llmModel: process.env.LLM_MODEL, // optional; tried before the provider's default models
  geminiApiKey: process.env.GEMINI_API_KEY,

  // Search and "Ask your notes"
  // One embedding model for everything: vectors from different models can't be compared.
  // Changing it re-indexes every note automatically (in the background).
  embeddingModel: process.env.EMBEDDING_MODEL || 'gemini-embedding-001',
  // "atlas": Atlas Vector Search + Atlas Search (indexes are created on startup);
  // "local": exact search inside the app (tests, or a MongoDB that isn't Atlas);
  // "auto" (default): Atlas when its search indexes are ready, otherwise local
  searchEngine: process.env.SEARCH_ENGINE || 'auto',

  // Background worker
  // RUN_WORKER=false: this process only serves the API (run `npm run worker` separately)
  runWorker: process.env.RUN_WORKER !== 'false',
  // A running job holds a lease for this long and renews it while it works; if the
  // process dies, the lease runs out and another worker takes the job over
  jobLeaseMs: Number(process.env.JOB_LEASE_MS) || 60_000,
  // On shutdown (e.g. a deploy), how long running jobs get to finish before they are
  // handed back to the queue. With the steps after it, shutdown stays under 30 s,
  // which is how long Render waits before force-stopping an instance.
  shutdownGraceMs: Number(process.env.SHUTDOWN_GRACE_MS) || 20_000,
};
