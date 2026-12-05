import fs from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";
import { watchChanges } from "../events/watchChanges.js";
import { toSpeechAudio } from "../services/media.service.js";
import { transcribe } from "../services/stt/index.js";
import { addNotesToNote } from "../services/notes.service.js";
import {
  getVideoInfo,
  pickCaptionTrack,
  getCaptions,
  downloadAudio,
  YOUTUBE_DEFAULT_TITLE,
} from "../services/youtube.service.js";
import { newLease, keepLeaseAlive } from "./lease.js";
import { MAX_ATTEMPTS, isRetryable, retryDelayMs } from "./retry.js";
import { startIndexer, stopIndexer, wakeIndexer } from "./indexer.js";
import { needsReindex } from "../services/search/reindex.js";
import { removeExpiredDemoAccounts } from "../services/demo/demo.service.js";

// MongoDB is the queue: a note with status "queued" is a waiting job. Any number of
// worker processes can share it:
// - a job is claimed atomically (findOneAndUpdate), so only one worker gets it
// - the claimer holds a lease on it, renewed while it works; if the process dies, the
//   lease runs out and another worker takes the job over (nothing is lost on a crash)
// - every write is conditional on still holding the lease ("fencing"), so a worker
//   that lost its lease can't overwrite the new holder's work
// - temporary failures (AI overloaded, network) are retried later with backoff
const CONCURRENCY = 2; // jobs processed at the same time by this process
const POLL_MS = 10_000; // safety net; finds expired leases and retries that are due
const DEMO_CLEANUP_MS = 60 * 60_000; // demo accounts that ran out are deleted hourly
const IN_PROGRESS = ["recording", "extracting", "transcribing", "summarizing"];

// Wake up as soon as any process queues a job (an upload, a finished live recording,
// a regenerate, a retry, a job handed back by a worker that shut down)
const QUEUED_PIPELINE = [
  {
    $match: {
      $or: [
        { operationType: "insert", "fullDocument.status": "queued" },
        { operationType: "update", "updateDescription.updatedFields.status": "queued" },
      ],
    },
  },
  { $project: { operationType: 1 } },
];

const running = new Map(); // noteId -> { noteId, token, controller, done }
let ticking = false;
let tickAgain = false;
let stopping = false;
let poller;
let queueWatcher;
let demoCleanup;

export async function startWorker() {
  stopping = false;
  queueWatcher = watchChanges(Note, QUEUED_PIPELINE, () => wakeWorker(), { name: "job-queue" });
  poller = setInterval(() => {
    wakeWorker();
    wakeIndexer(); // e.g. notes edited through the API, possibly in another process
  }, POLL_MS);
  demoCleanup = setInterval(cleanUpDemoAccounts, DEMO_CLEANUP_MS);
  cleanUpDemoAccounts();
  await queueWatcher.ready.catch(() => {}); // if it fails, it retries; polling still works
  logger.info({ concurrency: CONCURRENCY }, "Worker started");
  wakeWorker(); // jobs waiting from before, and jobs whose worker died
  await startIndexer(); // notes that need (re)indexing for search, including ones from before
}

function cleanUpDemoAccounts() {
  removeExpiredDemoAccounts()
    .then((accounts) => accounts && logger.info({ accounts }, "Deleted demo accounts that ran out"))
    .catch((err) => logger.warn({ err: err.message }, "Could not delete old demo accounts"));
}

// Starts waiting jobs if there is room. Safe to call any number of times.
export function wakeWorker() {
  if (stopping) return;
  if (ticking) {
    tickAgain = true;
    return;
  }
  tick();
}

async function tick() {
  ticking = true;
  try {
    while (!stopping && running.size < CONCURRENCY) {
      const note = await claimJob();
      if (!note) break;
      startJob(note);
    }
  } catch (err) {
    logger.error({ err }, "Worker could not claim a job");
  } finally {
    ticking = false;
    if (tickAgain) {
      tickAgain = false;
      wakeWorker();
    }
  }
}

// Atomically takes the oldest job that is either queued (and due) or running under a
// lease that ran out (its worker died), and puts this process's lease on it
function claimJob() {
  const now = new Date();
  return Note.findOneAndUpdate(
    {
      $or: [
        { status: "queued", runAfter: { $not: { $gt: now } } },
        { status: { $in: IN_PROGRESS }, "lease.expiresAt": { $not: { $gte: now } } },
      ],
    },
    { $set: { status: "extracting", lease: newLease() }, $unset: { runAfter: 1 }, $inc: { attempts: 1 } },
    { sort: { createdAt: 1 }, returnDocument: "after" },
  ).select("+filePath +lease");
}

function startJob(note) {
  const noteId = String(note._id);
  const job = { noteId, token: note.lease.token, controller: new AbortController() };
  job.done = processNote(note, job).finally(() => {
    running.delete(noteId);
    wakeWorker();
  });
  running.set(noteId, job);
}

// Finish what is running, then stop (on shutdown, e.g. a deploy). Jobs still running
// after `graceMs` are handed back to the queue, so another worker (or this one after
// the restart) continues them straight away instead of waiting for the lease to run out.
export async function stopWorker({ graceMs = env.shutdownGraceMs } = {}) {
  stopping = true;
  clearInterval(poller);
  clearInterval(demoCleanup);
  await queueWatcher?.close();
  const indexerStopped = stopIndexer({ graceMs: Math.min(5000, graceMs) });

  if (running.size) {
    logger.info({ jobs: running.size }, "Worker stopping, waiting for running jobs");
    await settled([...running.values()], graceMs);
  }
  const unfinished = [...running.values()];
  for (const job of unfinished) {
    // Not counted as a failed attempt: the job did nothing wrong
    await Note.updateOne(
      { _id: job.noteId, "lease.token": job.token },
      { $set: { status: "queued", progress: 0 }, $unset: { lease: 1 }, $inc: { attempts: -1 } },
    ).catch((err) => logger.error({ err, noteId: job.noteId }, "Could not hand a job back"));
    job.controller.abort(new Error("the worker is shutting down"));
  }
  if (unfinished.length) {
    logger.info({ jobs: unfinished.length }, "Handed unfinished jobs back to the queue");
    await settled(unfinished, 3000); // let them stop FFmpeg / yt-dlp and tidy up
  }
  await indexerStopped;
}

function settled(jobs, timeoutMs) {
  let timer;
  return Promise.race([
    Promise.allSettled(jobs.map((job) => job.done)),
    new Promise((resolve) => (timer = setTimeout(resolve, timeoutMs))),
  ]).finally(() => clearTimeout(timer));
}

async function setStage(note, status, progress) {
  note.status = status;
  note.progress = progress;
  note.error = undefined;
  await note.save();
}

// The pipeline: source -> transcript -> notes + mindmap.
// Steps already done (e.g. the transcript) are skipped, so retries and taken-over jobs
// continue where the last attempt stopped.
async function processNote(note, job) {
  const { token, controller } = job;
  const { signal } = controller;
  const noteId = String(note._id);
  const log = logger.child({ noteId, sourceType: note.sourceType, attempt: note.attempts });
  const started = Date.now();
  const timings = {}; // milliseconds per step, saved on the note and logged

  // Fencing: every note.save() below also requires that we still hold this lease
  note.$where = { "lease.token": token };
  const stopRenewing = keepLeaseAlive(note._id, token, {
    onLost: () => controller.abort(new Error("the note was deleted or another worker took the job over")),
    onError: (err) => log.warn({ err: err.message }, "Could not renew the job lease"),
  });

  // Temporary files: this attempt's own, and (when the job is over) everything for the note
  const files = {
    attempt: [], // e.g. converted audio
    attemptPrefix: `${noteId}.${token.slice(0, 8)}`, // e.g. YouTube downloads of this attempt
    upload: note.filePath, // the original upload, needed until the transcript is saved
  };
  let cleanup = "attempt";

  try {
    if (note.attempts > MAX_ATTEMPTS) {
      // Only happens when the process died during every attempt (e.g. a file that crashes it)
      throw new ApiError(500, "Processing kept failing; please try again later", { retryable: false });
    }

    if (!note.transcript?.text) {
      const stepStart = Date.now();
      if (note.sourceType === "youtube") {
        await transcribeYoutube(note, files, { log, signal });
      } else if (note.sourceType === "live") {
        // Live notes are transcribed while recording; nothing to redo
        throw new ApiError(410, "The recording ended before any speech was captured");
      } else {
        await transcribeUpload(note, files, signal);
      }
      timings.transcriptMs = Date.now() - stepStart;
    }
    // A recording cut off by a crash: its length is where the last words ended
    if (note.sourceType === "live" && !note.duration) {
      note.duration = Math.round(note.transcript.segments.at(-1)?.end ?? 0);
    }

    // Text -> study notes + mindmap (skipped if no speech was found)
    if (note.transcript.text) {
      const stepStart = Date.now();
      const { parts } = await addNotesToNote(note, { log, signal });
      timings.notesMs = Date.now() - stepStart;
      timings.notesParts = parts;
    } else {
      await setStage(note, "done", 100);
    }

    timings.totalMs = Date.now() - started;
    // New notes (or a new transcript): the search index is rebuilt in the background
    const reindex = note.transcript.text ? needsReindex() : { $set: {}, $unset: {} };
    await Note.updateOne(
      { _id: note._id, "lease.token": token },
      { $set: { timings, ...reindex.$set }, $unset: { lease: 1, ...reindex.$unset } },
    );
    if (note.transcript.text) wakeIndexer();
    cleanup = "all";
    log.info(
      { ...timings, transcriptSource: note.transcript.source, audioSeconds: note.duration },
      "Job done",
    );
  } catch (err) {
    cleanup = await handleFailure(note, job, err, log, Date.now() - started);
  } finally {
    stopRenewing();
    await removeFiles(noteId, files, cleanup);
  }
}

// Decides what happens after a failed attempt; returns which files can be removed
async function handleFailure(note, job, err, log, ms) {
  const { token, controller } = job;

  // Stopped on purpose (note deleted, job taken over, shutdown) or lease lost mid-save:
  // don't touch the note, it isn't ours any more
  if (controller.signal.aborted || err instanceof mongoose.Error.DocumentNotFoundError) {
    const reason = controller.signal.aborted ? controller.signal.reason?.message : "the lease was lost";
    log.info({ reason, ms }, "Job stopped");
    const stillExists = await Note.exists({ _id: note._id }).catch(() => true);
    return stillExists ? "attempt" : "all";
  }

  // A temporary problem: try again later, from the step that failed
  if (isRetryable(err) && note.attempts < MAX_ATTEMPTS) {
    const delay = retryDelayMs(note.attempts);
    const result = await Note.updateOne(
      { _id: note._id, "lease.token": token },
      {
        $set: { status: "queued", progress: 0, error: err.message, runAfter: new Date(Date.now() + delay) },
        $unset: { lease: 1 },
      },
    ).catch(() => ({ matchedCount: 0 }));
    log.warn({ err: err.message, stage: note.status, ms, retryInMs: delay }, "Job failed, will retry");
    if (result.matchedCount) setTimeout(wakeWorker, delay + 100).unref();
    return "attempt"; // keep the upload for the next attempt
  }

  // Permanent: keep the note, marked as failed, so the user can see what went wrong
  log.warn({ err: err.message, stage: note.status, ms }, "Job failed");
  const result = await Note.updateOne(
    { _id: note._id, "lease.token": token },
    { $set: { status: "failed", error: err.message }, $unset: { lease: 1, filePath: 1, runAfter: 1 } },
  ).catch(() => ({ matchedCount: 0 }));
  return result.matchedCount ? "all" : "attempt";
}

async function transcribeUpload(note, files, signal) {
  if (!note.filePath || !(await fileExists(note.filePath))) {
    throw new ApiError(410, "The uploaded file is no longer available. Please upload it again.");
  }
  await transcribeMediaFile(note, note.filePath, files, signal);
  // The transcript is saved: the original file isn't needed any more
  note.filePath = undefined;
  await note.save();
  await fs.rm(files.upload, { force: true });
}

// Any audio/video file -> small mono MP3 (FFmpeg) -> text (speech-to-text)
async function transcribeMediaFile(note, inputPath, files, signal) {
  await setStage(note, "extracting", 10);
  const audioPath = await toSpeechAudio(inputPath, { signal });
  files.attempt.push(audioPath);

  await setStage(note, "transcribing", 35);
  const result = await transcribe(audioPath, { signal });
  note.transcript = {
    text: result.text,
    language: result.language,
    segments: result.segments,
    source: "speech-to-text",
  };
  note.duration = result.duration;
}

// YouTube: use the video's captions if it has them (fast, free);
// otherwise download the audio and transcribe it like an uploaded file.
async function transcribeYoutube(note, files, { log, signal }) {
  await setStage(note, "extracting", 5);
  const info = await getVideoInfo(note.sourceUrl, { signal });
  if (info.duration > env.maxYoutubeMinutes * 60) {
    throw new ApiError(422, `Videos longer than ${env.maxYoutubeMinutes} minutes aren't supported`);
  }
  if (note.title === YOUTUBE_DEFAULT_TITLE && info.title) note.title = info.title;
  note.duration = info.duration;

  const outputBase = path.join(env.uploadDir, files.attemptPrefix);
  const track = pickCaptionTrack(info);
  if (track) {
    await setStage(note, "transcribing", 30);
    try {
      const segments = await getCaptions(note.sourceUrl, track, outputBase, { signal });
      if (segments.length) {
        note.transcript = {
          text: segments.map((segment) => segment.text).join(" "),
          language: track.lang.replace(/-orig$/, ""),
          segments,
          source: track.auto ? "auto-captions" : "captions",
        };
        return;
      }
    } catch (err) {
      if (signal.aborted) throw err;
      log.warn({ err: err.message }, "Captions failed, using the audio instead");
    }
  }

  await setStage(note, "extracting", 8);
  const audioFile = await downloadAudio(note.sourceUrl, outputBase, { signal });
  files.attempt.push(audioFile);
  await transcribeMediaFile(note, audioFile, files, signal);
}

// scope "attempt": only files this attempt made (another attempt may still need the
// upload). scope "all": the job is over, remove everything for the note, including
// files left behind by attempts whose process died.
async function removeFiles(noteId, files, scope) {
  const prefixes = [files.attemptPrefix];
  const paths = [...files.attempt];
  if (scope === "all") {
    prefixes.push(`${noteId}.`);
    if (files.upload) {
      paths.push(files.upload);
      prefixes.push(`${path.basename(files.upload)}.`); // its converted audio
    }
  }
  const names = await fs.readdir(env.uploadDir).catch(() => []);
  for (const name of names) {
    if (prefixes.some((prefix) => name.startsWith(prefix))) paths.push(path.join(env.uploadDir, name));
  }
  await Promise.all(paths.map((file) => fs.rm(file, { force: true })));
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
