import fs from "node:fs/promises";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/ApiError.js";
import { toSpeechAudio } from "../services/media.service.js";
import { transcribe } from "../services/stt/index.js";
import { addNotesToNote } from "../services/notes.service.js";

// MongoDB is the queue: a note with status "queued" is a waiting job.
const CONCURRENCY = 2; // jobs processed at the same time
const POLL_MS = 10_000; // safety net; normally wakeWorker() starts jobs immediately
const IN_PROGRESS = ["extracting", "transcribing", "summarizing"];

let active = 0;
let ticking = false;
let tickAgain = false;

export async function startWorker() {
  // Jobs that were running when the server stopped go back in the queue
  const { modifiedCount } = await Note.updateMany(
    { status: { $in: IN_PROGRESS } },
    { $set: { status: "queued", progress: 0 } },
  );
  if (modifiedCount) console.log(`Worker: re-queued ${modifiedCount} interrupted job(s)`);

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
    console.error("Worker error:", err.message);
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

// The pipeline: file -> audio -> transcript -> notes + mindmap.
// Steps already done (e.g. the transcript) are skipped, so jobs can resume.
async function processNote(note) {
  const tempFiles = note.filePath ? [note.filePath] : [];

  try {
    if (!note.transcript?.text) {
      if (!note.filePath || !(await fileExists(note.filePath))) {
        throw new ApiError(410, "The uploaded file is no longer available. Please upload it again.");
      }

      // 1. Audio/video -> small mono MP3
      await setStage(note, "extracting", 10);
      const audioPath = await toSpeechAudio(note.filePath);
      tempFiles.push(audioPath);

      // 2. MP3 -> text
      await setStage(note, "transcribing", 35);
      const result = await transcribe(audioPath);
      note.transcript = {
        text: result.text,
        language: result.language,
        segments: result.segments,
      };
      note.duration = result.duration;
      note.filePath = undefined; // the original file isn't needed any more
    }

    // 3. Text -> study notes + mindmap (skipped if no speech was found)
    if (note.transcript.text) {
      await addNotesToNote(note);
    } else {
      await setStage(note, "done", 100);
    }
  } catch (err) {
    console.error(`Job ${note._id} failed:`, err.message);
    // Keep the note, marked as failed, so the user can see what went wrong.
    // (save fails harmlessly if the note was deleted while processing)
    note.status = "failed";
    note.error = err.message;
    note.filePath = undefined;
    await note.save().catch(() => {});
  } finally {
    await Promise.all(tempFiles.map((file) => fs.rm(file, { force: true })));
  }
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
