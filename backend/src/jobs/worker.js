import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env.js";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";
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

// MongoDB is the queue: a note with status "queued" is a waiting job.
const CONCURRENCY = 2; // jobs processed at the same time
const POLL_MS = 10_000; // safety net; normally wakeWorker() starts jobs immediately
// "recording" too: a live recording cut off by a restart is finished from what was saved
const IN_PROGRESS = ["recording", "extracting", "transcribing", "summarizing"];

let active = 0;
let ticking = false;
let tickAgain = false;

export async function startWorker() {
  // Jobs that were running when the server stopped go back in the queue
  const { modifiedCount } = await Note.updateMany(
    { status: { $in: IN_PROGRESS } },
    { $set: { status: "queued", progress: 0 } },
  );
  if (modifiedCount) logger.info({ count: modifiedCount }, "Worker re-queued interrupted jobs");

  setInterval(wakeWorker, POLL_MS);
  wakeWorker();
}

// Call after queueing a job so it starts right away
export function wakeWorker() {
  if (ticking) {
    tickAgain = true;
    return;
  }
  tick();
}

async function tick() {
  ticking = true;
  try {
    while (active < CONCURRENCY) {
      // Atomically claim the oldest queued note, so no job is ever picked up twice
      const note = await Note.findOneAndUpdate(
        { status: "queued" },
        { $set: { status: "extracting" } },
        { sort: { createdAt: 1 }, returnDocument: "after" },
      ).select("+filePath");
      if (!note) break;

      active++;
      processNote(note).finally(() => {
        active--;
        wakeWorker();
      });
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

async function setStage(note, status, progress) {
  note.status = status;
  note.progress = progress;
  note.error = undefined;
  await note.save();
}

// The pipeline: source -> transcript -> notes + mindmap.
// Steps already done (e.g. the transcript) are skipped, so jobs can resume.
async function processNote(note) {
  const tempFiles = note.filePath ? [note.filePath] : [];
  const log = logger.child({ noteId: String(note._id), sourceType: note.sourceType });
  const started = Date.now();
  const timings = {}; // milliseconds per step, saved on the note and logged

  try {
    if (!note.transcript?.text) {
      const stepStart = Date.now();
      if (note.sourceType === "youtube") {
        await transcribeYoutube(note, tempFiles, log);
      } else if (note.sourceType === "live") {
        // Live notes are transcribed while recording; nothing to redo
        throw new ApiError(410, "The recording ended before any speech was captured");
      } else {
        await transcribeUpload(note, tempFiles);
      }
      timings.transcriptMs = Date.now() - stepStart;
    }

    // Text -> study notes + mindmap (skipped if no speech was found)
    if (note.transcript.text) {
      const stepStart = Date.now();
      const { parts } = await addNotesToNote(note, log);
      timings.notesMs = Date.now() - stepStart;
      timings.notesParts = parts;
    } else {
      await setStage(note, "done", 100);
    }

    timings.totalMs = Date.now() - started;
    // updateOne, not save: no extra "note:update" to the browser for bookkeeping
    await Note.updateOne({ _id: note._id }, { $set: { timings } });
    log.info(
      { ...timings, transcriptSource: note.transcript.source, audioSeconds: note.duration },
      "Job done",
    );
  } catch (err) {
    log.warn({ err: err.message, stage: note.status, ms: Date.now() - started }, "Job failed");
    // Keep the note, marked as failed, so the user can see what went wrong.
    // (save fails harmlessly if the note was deleted while processing)
    note.status = "failed";
    note.error = err.message;
    note.filePath = undefined;
    await note.save().catch(() => {});
  } finally {
    await Promise.all(tempFiles.map((file) => fs.rm(file, { force: true })));
    await removeFilesStartingWith(String(note._id)); // e.g. half-finished YouTube downloads
  }
}

async function transcribeUpload(note, tempFiles) {
  if (!note.filePath || !(await fileExists(note.filePath))) {
    throw new ApiError(410, "The uploaded file is no longer available. Please upload it again.");
  }
  await transcribeMediaFile(note, note.filePath, tempFiles);
  note.filePath = undefined; // the original file isn't needed any more
}

// Any audio/video file -> small mono MP3 (FFmpeg) -> text (speech-to-text)
async function transcribeMediaFile(note, inputPath, tempFiles) {
  await setStage(note, "extracting", 10);
  const audioPath = await toSpeechAudio(inputPath);
  tempFiles.push(audioPath);

  await setStage(note, "transcribing", 35);
  const result = await transcribe(audioPath);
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
async function transcribeYoutube(note, tempFiles, log) {
  await setStage(note, "extracting", 5);
  const info = await getVideoInfo(note.sourceUrl);
  if (info.duration > env.maxYoutubeMinutes * 60) {
    throw new ApiError(422, `Videos longer than ${env.maxYoutubeMinutes} minutes aren't supported`);
  }
  if (note.title === YOUTUBE_DEFAULT_TITLE && info.title) note.title = info.title;
  note.duration = info.duration;

  const outputBase = path.join(env.uploadDir, String(note._id));
  const track = pickCaptionTrack(info);
  if (track) {
    await setStage(note, "transcribing", 30);
    try {
      const segments = await getCaptions(note.sourceUrl, track, outputBase);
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
      log.warn({ err: err.message }, "Captions failed, using the audio instead");
    }
  }

  await setStage(note, "extracting", 8);
  const audioFile = await downloadAudio(note.sourceUrl, outputBase);
  tempFiles.push(audioFile);
  await transcribeMediaFile(note, audioFile, tempFiles);
}

async function removeFilesStartingWith(prefix) {
  const names = await fs.readdir(env.uploadDir).catch(() => []);
  await Promise.all(
    names
      .filter((name) => name.startsWith(prefix))
      .map((name) => fs.rm(path.join(env.uploadDir, name), { force: true })),
  );
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
