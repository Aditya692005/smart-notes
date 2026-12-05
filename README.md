# SmartNotes

[![CI](https://github.com/Aditya692005/smart-notes/actions/workflows/ci.yml/badge.svg)](https://github.com/Aditya692005/smart-notes/actions/workflows/ci.yml)

Turn lectures and meetings into study notes. Upload audio or video, paste a YouTube link, or record live from your microphone; SmartNotes produces a timestamped transcript, AI-written notes (summary, key points, action items, keywords) and an interactive mindmap.

## Features

- **Inputs:** audio/video upload, YouTube link (captions first, audio fallback), live microphone with real-time transcript
- **Outputs:** transcript with timestamps, structured notes, mindmap; edit notes and mindmap; export to Markdown, PDF (print) and SVG
- **Reliable background jobs:** MongoDB is the job queue. Jobs are claimed atomically and held under a renewed lease, so a crashed worker's job is taken over by another; fenced writes stop a worker that lost its lease from overwriting the new holder's work. Temporary failures (AI overloaded, network) are retried with exponential backoff and jitter; permanent ones fail at once. Deleting a note cancels its running requests (AbortSignal through Deepgram, Gemini, FFmpeg and yt-dlp).
- **Live progress across processes:** browsers get progress from a MongoDB change stream, so the API and any number of workers can run as separate processes
- **Graceful shutdown:** on deploy, running jobs get time to finish and are otherwise handed back to the queue; live recordings are stopped and saved; the health check reports 503 while draining
- **Long recordings (map-reduce):** transcripts over about an hour are split into balanced parts at segment boundaries; each part's notes are written in parallel (two at a time, at most 12 parts), then combined into one overview, key points and mindmap. The detailed notes keep each part's time range, e.g. `## Normalisation (25:10 - 49:58)`. If a single-call answer hits the model's output limit, the notes are rewritten in parts automatically.
- **Accounts:** each user sees only their own notes
- **Search and paging:** title search and source filter on the server, cursor-based "Load more"
- **Abuse protection:** per-user daily job limit (TTL-indexed usage log, race-safe), burst rate limits, one live recording per user, capped socket message size, validated edits
- **Operations:** structured JSON logs (pino) with request ids, per-step job timings saved on each note, security headers (helmet)

## Tech stack

| Part | Technology |
|---|---|
| Frontend | React (Vite), React Router, Bootstrap, Socket.IO client, react-markdown, markmap |
| Backend | Node.js, Express, Mongoose, Socket.IO, multer, Zod, pino, helmet |
| Database / queue | MongoDB Atlas (notes with status `queued` are the job queue) |
| Speech-to-text | Deepgram (files and live streaming) |
| AI notes | Google Gemini (free tier, with model fallback) |
| Media tools | FFmpeg, yt-dlp |
| Auth | JWT + bcrypt |

## How it works

```
upload / YouTube link / live mic
        -> note saved as "queued" (MongoDB)
        -> background worker: FFmpeg -> Deepgram (or YouTube captions) -> Gemini
        -> progress pushed to the browser over Socket.IO
```

The API and the worker only talk through the database:

```
API process                         MongoDB (replica set)                 worker process(es)
 POST /upload  -- insert "queued" ->  notes  -- change stream: queued --> claim (findOneAndUpdate,
                                       ^                                   lease = token + expiry)
 Socket.IO  <-- change stream: -------+------- fenced saves (lease.token) - FFmpeg / Deepgram / Gemini
 "note:update"  status, progress               lease renewed every 15 s     retry later on 429/503/network
```

| Failure | What happens |
|---|---|
| Worker process crashes mid-job | Its lease expires after 60 s; another worker (or the restarted one) takes the job over and continues from the last saved step |
| A worker stalls and loses its lease | Every save it makes is conditional on its lease token, so it can't overwrite the new holder; it notices at the next renewal and cancels its requests |
| AI service overloaded / rate limited, network error | Retried after about 30 s, 60 s, 120 s (with jitter), up to 4 attempts; the note shows "Retrying soon" |
| Bad file, private video, rejected API key | Fails at once with the reason |
| A file that crashes the worker every time | Each crash uses an attempt, so it stops after 4 |
| Note deleted while processing | Running requests are cancelled, temporary files removed |
| Deploy / restart (SIGTERM) | No new jobs; running ones get 20 s, then are handed back to the queue; live recordings are saved and queued |
| API process crashes during a live recording | The recording's lease expires; a worker writes notes from the transcript saved every few seconds |

Notes for long transcripts are written with map-reduce:

```
transcript (timed segments)
   -> split into N balanced parts (about 25 minutes each)
   -> map:    notes for each part   (Gemini, 2 parts at a time)
   -> reduce: summary, key points, action items, keywords, mindmap from the parts' summaries
   -> notes = overview + each part's notes in order, headed with its time range
```

The AI provider only answers "JSON matching this schema" (validated with Zod), so the splitting and combining work with any provider.

## Run locally

Requirements: Node.js 22.9+, FFmpeg and yt-dlp on your PATH, a MongoDB Atlas database, Deepgram and Gemini API keys.

```bash
# backend
cd backend
cp .env.example .env    # fill in the values
npm install
npm run dev             # http://localhost:5000

# frontend (second terminal)
cd frontend
cp .env.example .env
npm install
npm run dev             # http://localhost:5173
```

## Tests

```bash
cd backend && npm test     # API, worker pipeline and service tests
cd frontend && npm test    # utility tests
```

Backend tests use an in-memory MongoDB replica set (mongodb-memory-server; change streams need a replica set), so they need no `.env`, no Atlas and no API keys; Deepgram, Gemini, FFmpeg and yt-dlp are replaced with fakes. The first run downloads a MongoDB binary (~100 MB). GitHub Actions runs both suites, plus the frontend lint and build, on every push and pull request.

## Deployment

- **Backend:** Docker image (`backend/Dockerfile`, includes FFmpeg and yt-dlp) on Render. Set the variables from `backend/.env.example` in the dashboard, plus `TRUST_PROXY=1` and `CLIENT_URL` = the frontend URL, and set the health check path to `/api/health`. The API runs the worker in the same process by default. To scale them separately, set `RUN_WORKER=false` on the API and run `npm run worker` (as many as you like) on the same machine or with a shared upload folder, since uploads wait on local disk until processed.
- **Frontend:** Vercel, root directory `frontend`, with `VITE_API_URL` = the backend URL.
- **Database:** MongoDB Atlas (any replica set works; change streams don't run on a standalone server); allow access from the backend host.
