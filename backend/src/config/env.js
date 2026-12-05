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

  // Login tokens
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  // Uploads: temporary media files live in backend/uploads/ (UPLOAD_DIR overrides, e.g. in tests)
  uploadDir: process.env.UPLOAD_DIR || fileURLToPath(new URL('../../uploads', import.meta.url)),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB) || 100,

  // YouTube
  ytdlpPath: process.env.YTDLP_PATH || 'yt-dlp',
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
};
