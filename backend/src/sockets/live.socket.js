import { env } from "../config/env.js";
import { Note } from "../models/Note.js";
import { openLiveTranscription } from "../services/stt/deepgram.live.js";
import { newLease, renewLease, renewEveryMs } from "../jobs/lease.js";
import { logger } from "../utils/logger.js";
import { useDailyJob } from "../services/quota.service.js";

const LANGUAGES = ["en", "multi"]; // English, or mixed languages (e.g. Hindi + English)
// How often the growing transcript is saved (and the recording's lease renewed)
const SAVE_EVERY_MS = Math.min(5000, renewEveryMs());
// The browser sends a chunk every 250 ms, a few KB each; much bigger means a misbehaving client
export const MAX_CHUNK_BYTES = 64 * 1024;

// Users with a recording in progress on this server, to allow one at a time per user
// (across all their tabs and devices). Checked and set without any await in between,
// so two tabs pressing Start at the same moment can't both get through.
const activeRecorders = new Set();

// Every recording in progress on this server, to stop them all on shutdown
const stoppers = new Set();

// On shutdown (e.g. a deploy): stop every recording, keeping what was said. Each note is
// queued as usual, so a worker writes its notes (here after the restart, or elsewhere).
export async function stopAllRecordings() {
  await Promise.allSettled(
    [...stoppers].map((stop) =>
      stop("The server is restarting. Your recording was stopped and saved; its notes will be written shortly."),
    ),
  );
}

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
      // The lease marks the recording as alive. If this server crashes, nobody renews
      // it, and when it runs out a worker writes notes from the transcript saved so far.
      const lease = newLease();
      note = await Note.create({
        user: userId,
        title: title || defaultTitle(),
        sourceType: "live",
        status: "recording",
        progress: 0,
        transcript: { text: "", segments: [], language, source: "speech-to-text" },
        lease,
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
        token: lease.token,
        live,
        segments,
        startedAt: Date.now(),
        saver: setInterval(
          () => saveProgress(note._id, lease.token, segments, () => endWithError(NOTE_GONE)),
          SAVE_EVERY_MS,
        ),
        limit: setTimeout(
          () => endWithError(`Recordings are limited to ${env.maxLiveMinutes} minutes`),
          env.maxLiveMinutes * 60 * 1000,
        ),
      };
      stoppers.add(endWithError);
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
    return stopSession();
  }

  // Safe to call more than once; every caller gets the same result
  function stopSession() {
    if (!session) return Promise.resolve(null);
    session.stopping ??= finishSession(session).finally(() => {
      session = null;
      activeRecorders.delete(userId);
      stoppers.delete(endWithError);
    });
    return session.stopping;
  }
}

const NOTE_GONE = "This recording's note was deleted, so the recording was stopped.";

async function finishSession({ noteId, token, live, segments, startedAt, saver, limit }) {
  clearInterval(saver);
  clearTimeout(limit);
  await live.finish(); // waits for Deepgram's last words

  const text = segments.map((segment) => segment.text).join(" ");
  const outcome = text
    ? { status: "queued", progress: 0 } // a worker writes notes + mindmap (it is woken by the change)
    : { status: "failed", error: "No speech was detected in the recording" };
  // Only while we still hold the recording's lease: not if the note was deleted, or a
  // worker already took it over because this server stopped renewing the lease
  const result = await Note.updateOne(
    { _id: noteId, "lease.token": token },
    {
      $set: {
        ...outcome,
        "transcript.text": text,
        "transcript.segments": segments,
        duration: Math.round((Date.now() - startedAt) / 1000),
      },
      $unset: { lease: 1 },
    },
  );
  return result.matchedCount ? noteId : null;
}

// Save the transcript so far and renew the recording's lease, so a crash or restart
// loses at most a few seconds. If the note is gone (deleted), stop recording.
async function saveProgress(noteId, token, segments, onNoteGone) {
  const transcript = segments.length
    ? {
        "transcript.segments": segments,
        "transcript.text": segments.map((segment) => segment.text).join(" "),
      }
    : {};
  try {
    if (!(await renewLease(noteId, token, transcript))) onNoteGone();
  } catch (err) {
    logger.error({ err, noteId: String(noteId) }, "Could not save live transcript");
  }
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
