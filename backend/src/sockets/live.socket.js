import { env } from "../config/env.js";
import { Note } from "../models/Note.js";
import { openLiveTranscription } from "../services/stt/deepgram.live.js";
import { wakeWorker } from "../jobs/worker.js";
import { logger } from "../utils/logger.js";
import { useDailyJob } from "../services/quota.service.js";

const LANGUAGES = ["en", "multi"]; // English, or mixed languages (e.g. Hindi + English)
const SAVE_EVERY_MS = 5000; // how often the growing transcript is saved while recording
// The browser sends a chunk every 250 ms, a few KB each; much bigger means a misbehaving client
export const MAX_CHUNK_BYTES = 64 * 1024;

// Users with a recording in progress on this server, to allow one at a time per user
// (across all their tabs and devices). Checked and set without any await in between,
// so two tabs pressing Start at the same moment can't both get through.
const activeRecorders = new Set();

// Live microphone recording over this socket:
//   live:start {title, language} -> creates a "recording" note, opens a Deepgram stream
//   live:audio <binary chunk>     -> forwarded to Deepgram
//   live:transcript {text, isFinal, start, end}  <- words as they are recognised
//   live:stop                     -> finishes the transcript and queues notes + mindmap
export function registerLiveHandlers(socket) {
  const userId = socket.data.userId; // set by the login check in sockets/index.js
  let session = null;

  socket.on("live:start", async (options, ack) => {
    if (typeof ack !== "function") return;
    if (session) return ack({ error: "A recording is already in progress" });
    if (activeRecorders.has(userId)) {
      return ack({ error: "You're already recording in another tab or device. Stop that one first." });
    }
    activeRecorders.add(userId);

    const language = LANGUAGES.includes(options?.language) ? options.language : "en";
    const title = typeof options?.title === "string" ? options.title.trim().slice(0, 200) : "";
    let note;
    try {
      await useDailyJob(userId, "live");
      note = await Note.create({
        user: userId,
        title: title || defaultTitle(),
        sourceType: "live",
        status: "recording",
        progress: 0,
        transcript: { text: "", segments: [], language, source: "speech-to-text" },
      });

      const segments = [];
      const live = openLiveTranscription({
        language,
        onResult: (result) => {
          socket.emit("live:transcript", result);
          if (result.isFinal) segments.push({ start: result.start, end: result.end, text: result.text });
        },
        onError: (err) => endWithError(err.message),
      });

      session = {
        noteId: note._id,
        live,
        segments,
        startedAt: Date.now(),
        saver: setInterval(() => saveProgress(note._id, segments), SAVE_EVERY_MS),
        limit: setTimeout(
          () => endWithError(`Recordings are limited to ${env.maxLiveMinutes} minutes`),
          env.maxLiveMinutes * 60 * 1000,
        ),
      };
      ack({ noteId: note._id });
      // The tab closed while we were setting up: finish straight away
      if (socket.disconnected) stopSession();
    } catch (err) {
      activeRecorders.delete(userId);
      // Nothing was recorded yet, so don't leave an empty "recording" note behind
      if (note) await Note.deleteOne({ _id: note._id }).catch(() => {});
      ack({ error: err.message });
    }
  });

  socket.on("live:audio", (chunk) => {
    if (!session || session.stopping || !Buffer.isBuffer(chunk)) return;
    if (chunk.length > MAX_CHUNK_BYTES) {
      endWithError("Audio chunk too large; the recording was stopped and what was said so far was saved");
      return;
    }
    session.live.send(chunk);
  });

  socket.on("live:stop", async (ack) => {
    const noteId = await stopSession();
    if (typeof ack === "function") ack(noteId ? { noteId } : { error: "No recording in progress" });
  });

  // Closing the tab or losing the connection ends the recording, keeping what was said
  socket.on("disconnect", () => stopSession());

  function endWithError(message) {
    socket.emit("live:error", { message });
    stopSession();
  }

  // Safe to call more than once; every caller gets the same result
  function stopSession() {
    if (!session) return Promise.resolve(null);
    session.stopping ??= finishSession(session).finally(() => {
      session = null;
      activeRecorders.delete(userId);
    });
    return session.stopping;
  }
}

async function finishSession({ noteId, live, segments, startedAt, saver, limit }) {
  clearInterval(saver);
  clearTimeout(limit);
  await live.finish(); // waits for Deepgram's last words

  const note = await Note.findById(noteId);
  if (!note) return null; // deleted while recording

  const text = segments.map((segment) => segment.text).join(" ");
  note.set("transcript.text", text);
  note.set("transcript.segments", segments);
  note.duration = Math.round((Date.now() - startedAt) / 1000);
  if (text) {
    note.status = "queued"; // the worker writes notes + mindmap
    note.progress = 0;
  } else {
    note.status = "failed";
    note.error = "No speech was detected in the recording";
  }
  await note.save();
  if (text) wakeWorker();
  return note._id;
}

// Save the transcript so far, so a crash or restart loses at most a few seconds
async function saveProgress(noteId, segments) {
  if (!segments.length) return;
  await Note.updateOne(
    { _id: noteId, status: "recording" },
    {
      $set: {
        "transcript.segments": segments,
        "transcript.text": segments.map((segment) => segment.text).join(" "),
      },
    },
  ).catch((err) => logger.error({ err, noteId: String(noteId) }, "Could not save live transcript"));
}

function defaultTitle() {
  const when = new Date().toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `Recording ${when}`;
}
