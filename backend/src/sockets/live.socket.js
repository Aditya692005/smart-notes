import { env } from "../config/env.js";
import { Note } from "../models/Note.js";
import { openLiveTranscription } from "../services/stt/deepgram.live.js";
import { wakeWorker } from "../jobs/worker.js";

const LANGUAGES = ["en", "multi"]; // English, or mixed languages (e.g. Hindi + English)
const SAVE_EVERY_MS = 5000; // how often the growing transcript is saved while recording

// Live microphone recording over this socket:
//   live:start {title, language} -> creates a "recording" note, opens a Deepgram stream
//   live:audio <binary chunk>     -> forwarded to Deepgram
//   live:transcript {text, isFinal, start, end}  <- words as they are recognised
//   live:stop                     -> finishes the transcript and queues notes + mindmap
export function registerLiveHandlers(socket) {
  let session = null;

  socket.on("live:start", async (options, ack) => {
    if (typeof ack !== "function") return;
    if (session) return ack({ error: "A recording is already in progress" });

    const language = LANGUAGES.includes(options?.language) ? options.language : "en";
    try {
      const note = await Note.create({
        user: socket.data.userId, // set by the login check in sockets/index.js
        title: options?.title?.trim() || defaultTitle(),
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
        onError: (err) => {
          socket.emit("live:error", { message: err.message });
          stopSession();
        },
      });

      session = {
        noteId: note._id,
        live,
        segments,
        startedAt: Date.now(),
        saver: setInterval(() => saveProgress(note._id, segments), SAVE_EVERY_MS),
        limit: setTimeout(() => {
          socket.emit("live:error", { message: `Recordings are limited to ${env.maxLiveMinutes} minutes` });
          stopSession();
        }, env.maxLiveMinutes * 60 * 1000),
      };
      ack({ noteId: note._id });
    } catch (err) {
      ack({ error: err.message });
    }
  });

  socket.on("live:audio", (chunk) => {
    if (session && !session.stopping && Buffer.isBuffer(chunk)) session.live.send(chunk);
  });

  socket.on("live:stop", async (ack) => {
    const noteId = await stopSession();
    if (typeof ack === "function") ack(noteId ? { noteId } : { error: "No recording in progress" });
  });

  // Closing the tab or losing the connection ends the recording, keeping what was said
  socket.on("disconnect", () => stopSession());

  // Safe to call more than once; every caller gets the same result
  function stopSession() {
    if (!session) return Promise.resolve(null);
    session.stopping ??= finishSession(session).finally(() => {
      session = null;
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
  ).catch((err) => console.error("Could not save live transcript:", err.message));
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
