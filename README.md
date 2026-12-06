# SmartNotes

[![CI](https://github.com/Aditya692005/smart-notes/actions/workflows/ci.yml/badge.svg)](https://github.com/Aditya692005/smart-notes/actions/workflows/ci.yml)

**Turn lectures, meetings and YouTube videos into notes you can search, study and share.**

Upload a recording, paste a YouTube link or record live from the microphone. SmartNotes writes a timestamped transcript, structured notes and a mindmap, makes flashcards for spaced repetition, and answers questions across all your recordings with citations that jump to the exact moment.

**Live demo: https://smartnotes-seven.vercel.app** (click **Try the demo**: a temporary account with sample notes, no sign-up. The free server sleeps when idle, so the first request can take about a minute.)

<!-- SCREENSHOTS: uncomment once the images are in docs/screenshots/
| Notes, with the video and a clickable transcript | Ask your notes, with citations |
|---|---|
| ![Note page](docs/screenshots/note.png) | ![Ask your notes](docs/screenshots/ask.png) |
| **Mindmap** | **Flashcards with spaced repetition** |
| ![Mindmap](docs/screenshots/mindmap.png) | ![Study session](docs/screenshots/study.png) |
-->

## Engineering highlights

- **A job queue on MongoDB that survives crashes.** Workers claim jobs atomically and hold a renewed lease; if a worker dies, another takes the job over and continues from the last saved step. Every write is fenced by the lease token, so a stalled worker can't overwrite the new owner's work. Temporary failures are retried with exponential backoff and jitter, and deleting a note cancels its running requests through an AbortSignal.
- **API and workers scale separately.** They only talk through the database: workers wake up from a change stream, browsers get progress over Socket.IO from another change stream, and deploys drain gracefully (the health check reports 503, unfinished jobs go back to the queue).
- **Retrieval-augmented answers.** Hybrid retrieval (Atlas Vector Search over Gemini embeddings plus Atlas Search BM25) merged with Reciprocal Rank Fusion and always filtered by user. Answers cite numbered sources, and citations the model invents are removed. Unchanged pieces keep their embeddings, and a note's new index replaces the old one in a transaction.
- **Hour-long recordings.** Map-reduce summarisation splits long transcripts into balanced parts at segment boundaries, writes each part's notes in parallel and combines them; an answer cut off by the model's output limit falls back to parts automatically.
- **Study tools.** SM-2 spaced repetition with compare-and-set reviews (a double click can't grade a card twice), timestamps that drive an embedded YouTube player, and revocable share links that expose an allowlist of fields.
- **Abuse protection.** Race-safe daily quotas per user, burst rate limits, validated input, and isolated demo accounts with smaller limits that delete themselves after 24 hours.
- **Tested.** 335 backend tests run against an in-memory MongoDB replica set, with fakes for Deepgram, Gemini, FFmpeg and yt-dlp and all outside network calls blocked; 65 frontend tests; the key safeguards are mutation-tested; CI runs on every push.

## Architecture

```mermaid
flowchart LR
  browser["Browser (React)"]
  api["API process (Express, Socket.IO)"]
  db[("MongoDB Atlas: notes queue, search chunks, vector and full-text indexes")]
  worker["Worker processes"]
  media["FFmpeg, yt-dlp"]
  stt["Deepgram speech-to-text"]
  llm["Gemini: notes, embeddings, answers"]

  browser -->|"REST + JWT"| api
  api -->|"Socket.IO: progress, live transcript"| browser
  api -->|"insert queued note"| db
  db -->|"change stream: note updates"| api
  db -->|"change stream: new job"| worker
  worker -->|"claim with lease, fenced saves"| db
  worker --> media
  worker --> stt
  worker --> llm
  api -->|"Ask: search, then answer"| llm
```

## Performance

Measured on the live deployment (Render's free plan, Gemini and Deepgram free tiers) in December 2026, with `npm run benchmark`: 7 real jobs, 276 minutes of recordings.

| Transcript from | Jobs | Median length | Transcript | Notes | Total (median) | Total (p90) | Speed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| YouTube, captions | 4 | 33.9 min | 58.7 s | 37.4 s | 1 min 38 s | 4 min 33 s | 21x |
| Uploaded audio / video | 2 | 11.8 min | 33.3 s | 14.3 s | 47.6 s | 1 min 53 s | 15x |
| Live recording (notes only) | 1 | 2.9 min | - | 12.1 s | 12.2 s | 12.2 s | 14x |
| **All** | 7 | 30.0 min | 58.7 s | 37.4 s | 1 min 38 s | 4 min 33 s | 16x |

| Notes written with | Jobs | Median length | Median parts | Notes time (median) |
| --- | --- | --- | --- | --- |
| One AI call | 6 | 11.8 min | 1 | 36.5 s |
| Map-reduce (in parts) | 1 | 125.8 min | 4 | 3 min 35 s |

Speed = recording length / processing time, so 16x means an hour of recording is processed in under 4 minutes. Times exclude time waiting in the queue. A two-hour lecture was written as 4 parts and combined, with notes ready in 3.5 minutes. See [Benchmark](#benchmark) to run it yourself.

## Features

- **Try it without signing up:** "Try the demo" creates a private, temporary account with a sample lecture, meeting and video (notes, mindmaps, flashcards, named speakers), deleted after 24 hours
- **Inputs:** audio/video upload, YouTube link (captions first, audio fallback), live microphone with real-time transcript
- **Outputs:** transcript with timestamps, structured notes, mindmap; edit notes and mindmap; export to Markdown, PDF (print) and SVG
- **Reliable background jobs:** MongoDB is the job queue. Jobs are claimed atomically and held under a renewed lease, so a crashed worker's job is taken over by another; fenced writes stop a worker that lost its lease from overwriting the new holder's work. Temporary failures (AI overloaded, network) are retried with exponential backoff and jitter; permanent ones fail at once. Deleting a note cancels its running requests (AbortSignal through Deepgram, Gemini, FFmpeg and yt-dlp).
- **Live progress across processes:** browsers get progress from a MongoDB change stream, so the API and any number of workers can run as separate processes
- **Graceful shutdown:** on deploy, running jobs get time to finish and are otherwise handed back to the queue; live recordings are stopped and saved; the health check reports 503 while draining
- **Long recordings (map-reduce):** transcripts over about an hour are split into balanced parts at segment boundaries; each part's notes are written in parallel (two at a time, at most 12 parts), then combined into one overview, key points and mindmap. The detailed notes keep each part's time range, e.g. `## Normalisation (25:10 - 49:58)`. If a single-call answer hits the model's output limit, the notes are rewritten in parts automatically.
- **Accounts:** each user sees only their own notes
- **Ask your notes (RAG):** ask a question across all your recordings (or one) and get an answer written only from them, with numbered citations that link to the recording and, for YouTube, to the exact moment in the video. Hybrid retrieval: Atlas Vector Search (Gemini embeddings) plus Atlas Search full-text (BM25, typo-tolerant), merged with Reciprocal Rank Fusion, always pre-filtered by user
- **Find exact words:** full-text search through every transcript, with the matching passages and their time
- **Clickable timestamps:** YouTube notes embed the video; every time in the transcript, in the notes' part headings and in Ask citations jumps the video there, and the line being spoken is highlighted as it plays. Other notes jump to that line of the transcript
- **Flashcards with spaced repetition:** the AI writes question/answer cards from a note (no repeats of existing questions), or write your own; study them with SM-2 scheduling ("Again / Hard / Good / Easy", each showing when the card would come back). Reviews use compare-and-set, so a double click or a second tab can't apply two grades
- **Speaker names:** rename "Speaker 1" to a real name; used in the transcript, exports and shared links
- **Share links:** a read-only link to a note (notes, mindmap, transcript, video) for anyone, optionally expiring after 1, 7 or 30 days, revocable at any time; the public endpoint returns an allowlist of fields only, with `no-store` and `noindex` headers
- **Search and paging:** title search and source filter on the server, cursor-based "Load more"
- **Abuse protection:** per-user daily job limit (TTL-indexed usage log, race-safe), burst rate limits, one live recording per user, capped socket message size, validated edits
- **Operations:** structured JSON logs (pino) with request ids, per-step job timings saved on each note, security headers (helmet)

## Tech stack

| Part | Technology |
|---|---|
| Frontend | React (Vite), React Router, Bootstrap, Socket.IO client, react-markdown, markmap |
| Backend | Node.js, Express, Mongoose, Socket.IO, multer, Zod, pino, helmet |
| Search | Atlas Vector Search, Atlas Search, Gemini embeddings |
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

"Ask your notes" (retrieval-augmented generation):

```
note finished / edited
   -> indexer (background, one note at a time): summary piece + ~1200-character transcript
      pieces with their time range -> Gemini embeddings (768 dimensions) -> notechunks
      (pieces whose text didn't change keep their embedding; the new set replaces the old
       one in a MongoDB transaction, only if the note wasn't edited or deleted meanwhile)
question
   -> embed -> Atlas Vector Search (by meaning) + Atlas Search (by words), both filtered by user
   -> Reciprocal Rank Fusion -> top 8 pieces, numbered
   -> Gemini answers from those pieces only, citing [n]; unknown citations are removed
```

The app creates the two Atlas Search indexes itself on startup and searches inside the app (exact cosine similarity and a MongoDB text index) until Atlas has built them, or when running on a MongoDB that isn't Atlas, as in the tests.

<details>
<summary>If the log says the search indexes couldn't be created</summary>

In Atlas: your cluster, then **Atlas Search**, then **Create Search Index**, then the **JSON Editor**. Choose the `notechunks` collection of your database and create these two:

`chunk_vectors`, type **Vector Search**:

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 768,
      "similarity": "dotProduct"
    },
    {
      "type": "filter",
      "path": "user"
    },
    {
      "type": "filter",
      "path": "note"
    },
    {
      "type": "filter",
      "path": "model"
    }
  ]
}
```

`chunk_text`, type **Atlas Search**:

```json
{
  "mappings": {
    "dynamic": false,
    "fields": {
      "text": {
        "type": "string",
        "analyzer": "lucene.standard"
      },
      "user": {
        "type": "objectId"
      },
      "note": {
        "type": "objectId"
      }
    }
  }
}
```
</details>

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
cd backend && npm test     # 335 tests: API, worker pipeline, sockets, search, services
cd frontend && npm test    # 65 tests: utilities, and components rendered to HTML (no browser needed)
```

Backend tests use an in-memory MongoDB replica set (mongodb-memory-server; change streams need a replica set), so they need no `.env`, no Atlas and no API keys; Deepgram, Gemini, FFmpeg and yt-dlp are replaced with fakes, and any real outside request fails the test. The first run downloads a MongoDB binary (~100 MB). GitHub Actions runs both suites, plus the frontend lint and build, on every push and pull request.

The safeguards (lease fencing, quotas, share-link access, flashcard review races, demo account clean-up and others) were also checked by mutation testing: each one was broken on purpose, and the tests failed every time.

## Benchmark

```bash
cd backend
npm run benchmark                # every finished job in the database in backend/.env
npm run benchmark -- --days 30   # only the last 30 days
```

The worker saves how long each step of each job took (`note.timings`). The script only reads them and prints Markdown tables: per transcript source (YouTube captions, speech-to-text, live), the median and 90th-percentile processing time and the speed relative to the recording's length, plus single-call notes compared with map-reduce notes.

## Deployment

- **Database:** MongoDB Atlas. Any replica set works (change streams don't run on a standalone server); the free M0 cluster is enough. Under **Network Access**, allow `0.0.0.0/0` if the backend host has no fixed IP address (Render's free plan doesn't).
- **Backend:** the Docker image in `backend/Dockerfile` (includes FFmpeg and yt-dlp), e.g. a Render web service with root directory `backend`. Set the variables from `backend/.env.example`, plus `TRUST_PROXY=1` and `CLIENT_URL` = the frontend's URL, and set the health check path to `/api/health`. The API runs the worker in the same process by default. To scale them separately, set `RUN_WORKER=false` on the API and run `npm run worker` (as many as you like) on the same machine or with a shared upload folder, since uploads wait on local disk until processed.
- **Frontend:** Vercel, root directory `frontend`, with `VITE_API_URL` = the backend's URL. `vercel.json` sends every path to the app, so share links and page reloads work.
- **YouTube on cloud hosts:** YouTube asks servers in data centres (Render, AWS and others) to sign in, so YouTube links usually fail on a hosted backend; the app then suggests uploading the audio instead. They work when the backend runs on your own computer. On a hosted backend, set `YTDLP_COOKIES_FILE` to a cookies.txt exported from a throwaway YouTube account (on Render: a Secret File, `/etc/secrets/youtube-cookies.txt`). The app gives yt-dlp a private, writable copy. The cookies expire every few weeks; the log says when to export new ones. Never use your main Google account for this.
- **Demo accounts** are on by default; set `DEMO_ENABLED=false` to turn them off, or change their limits with the `DEMO_*` variables.
