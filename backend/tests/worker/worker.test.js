import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Short leases so the tests about leases don't wait long (renewed every 250 ms).
// Set before the app's modules are loaded, since env.js reads it once.
vi.hoisted(() => {
  process.env.JOB_LEASE_MS = "1000";
});
import { env } from "../../src/config/env.js";
import { Note } from "../../src/models/Note.js";
import { noteEvents } from "../../src/events/noteEvents.js";
import { startNoteUpdates } from "../../src/events/noteUpdates.js";
import { startWorker, stopWorker, wakeWorker } from "../../src/jobs/worker.js";
import { MAX_ATTEMPTS } from "../../src/jobs/retry.js";
import { wakeIndexer } from "../../src/jobs/indexer.js";
import { toSpeechAudio } from "../../src/services/media.service.js";
import { transcribe } from "../../src/services/stt/index.js";
import { generateStudyNotes } from "../../src/services/llm/index.js";
import { downloadAudio, getCaptions, getVideoInfo } from "../../src/services/youtube.service.js";
import { ApiError } from "../../src/utils/ApiError.js";
import { useTestDb } from "../helpers/db.js";
import { createUser } from "../helpers/factories.js";

// The real pipeline runs (queue, stages, saving, cleanup); only the slow or paid
// outside tools are fakes: FFmpeg, Deepgram, Gemini and yt-dlp.
vi.mock("../../src/services/media.service.js", () => ({ toSpeechAudio: vi.fn() }));
vi.mock("../../src/services/stt/index.js", () => ({ transcribe: vi.fn() }));
vi.mock("../../src/services/llm/index.js", () => ({ generateStudyNotes: vi.fn() }));
// Search indexing has its own tests (tests/search); here we only check it's asked for
vi.mock("../../src/jobs/indexer.js", () => ({
  wakeIndexer: vi.fn(),
  startIndexer: vi.fn(),
  stopIndexer: vi.fn(async () => {}),
}));
vi.mock("../../src/services/youtube.service.js", async (importOriginal) => ({
  ...(await importOriginal()), // keep the real pickCaptionTrack etc.
  getVideoInfo: vi.fn(),
  getCaptions: vi.fn(),
  downloadAudio: vi.fn(),
}));

useTestDb();

const STUDY_NOTES = {
  summary: "About joins.",
  markdown: "## Joins",
  keyPoints: ["Inner joins keep matching rows"],
  actionItems: ["Read chapter 4"],
  keywords: ["join"],
  mindmap: "# Joins\n## Inner",
};

const TRANSCRIPT = {
  text: "Hello class. Today, joins.",
  language: "en",
  duration: 12.5,
  segments: [{ start: 0, end: 12.5, text: "Hello class. Today, joins.", speaker: "Speaker 1" }],
};

let alice;
let noteUpdates;

beforeAll(async () => {
  await fs.mkdir(env.uploadDir, { recursive: true });
  // What the browser would be sent: note changes from the database's change stream
  noteUpdates = startNoteUpdates();
  await noteUpdates.ready;
});
afterAll(() => noteUpdates.close());

beforeEach(async () => {
  vi.resetAllMocks();

  // Default fakes: FFmpeg writes a small file, the AI services succeed
  toSpeechAudio.mockImplementation(async (input) => {
    const output = `${input}.speech.mp3`;
    await fs.writeFile(output, "mp3");
    return output;
  });
  transcribe.mockResolvedValue(TRANSCRIPT);
  generateStudyNotes.mockResolvedValue({ notes: STUDY_NOTES, parts: 1 });

  alice = await createUser();
});

afterEach(() => vi.restoreAllMocks());

const fileExists = (file) =>
  fs.access(file).then(
    () => true,
    () => false,
  );

// A queued upload with a real file on disk, like POST /api/upload/file creates
async function queueUpload(fields = {}) {
  const filePath = path.join(env.uploadDir, `${crypto.randomUUID()}.mp4`);
  await fs.writeFile(filePath, "fake video");
  const note = await Note.create({
    user: alice.user._id,
    title: "Lecture",
    sourceType: "video",
    status: "queued",
    filePath,
    ...fields,
  });
  return { note, filePath };
}

function queueYoutube(fields = {}) {
  return Note.create({
    user: alice.user._id,
    title: "YouTube video",
    sourceType: "youtube",
    sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    status: "queued",
    ...fields,
  });
}

// Waits until the worker has finished the note (done or failed) and returns it
function finished(noteId) {
  return vi.waitFor(
    async () => {
      const note = await Note.findById(noteId).select("+filePath");
      expect(["done", "failed"]).toContain(note.status);
      return note;
    },
    { timeout: 5000, interval: 25 },
  );
}

// Collects the live updates sent for one note, as the browser would see them: each
// update has only the fields that changed, so it's merged into the state so far
function watchUpdates(noteId) {
  const states = [];
  const listener = ({ note }) => {
    if (String(note._id) !== String(noteId)) return;
    states.push({ ...states.at(-1), ...note });
  };
  noteEvents.on("update", listener);
  return {
    states,
    // Waits until the browser would show the note as finished
    finished: () =>
      vi.waitFor(() => expect(["done", "failed"]).toContain(states.at(-1)?.status), { timeout: 5000 }),
    stop: () => noteEvents.off("update", listener),
  };
}
// The statuses shown one after another (each change once)
const statusesShown = (states) =>
  states.map((s) => s.status).filter((status, i, all) => status !== all[i - 1] && status !== "queued");

// Temp files are removed just after the final save, so wait for that too
function removed(file) {
  return vi.waitFor(async () => expect(await fileExists(file)).toBe(false), { timeout: 5000 });
}

describe("uploaded files", () => {
  it("go through every stage to a finished note, then the files are removed", async () => {
    const { note: queued, filePath } = await queueUpload();
    const updates = watchUpdates(queued._id);

    wakeWorker();
    const note = await finished(queued._id);
    await updates.finished();
    updates.stop();

    expect(note.status).toBe("done");
    expect(note.progress).toBe(100);
    expect(note.transcript).toMatchObject({ text: TRANSCRIPT.text, language: "en", source: "speech-to-text" });
    expect(note.transcript.segments[0].speaker).toBe("Speaker 1");
    expect(note.duration).toBe(12.5);
    expect(note.notes.toObject()).toMatchObject({ summary: "About joins.", actionItems: ["Read chapter 4"] });
    expect(note.mindmap).toBe("# Joins\n## Inner");
    expect(note.filePath).toBeUndefined();

    // The browser was told about each stage, with progress only going up
    expect(statusesShown(updates.states)).toEqual(["extracting", "transcribing", "summarizing", "done"]);
    const progress = updates.states.map((u) => u.progress ?? 0);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(updates.states.at(-1).progress).toBe(100);

    expect(toSpeechAudio).toHaveBeenCalledWith(filePath, { signal: expect.any(AbortSignal) });
    expect(transcribe).toHaveBeenCalledWith(`${filePath}.speech.mp3`, { signal: expect.any(AbortSignal) });
    expect(generateStudyNotes).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Lecture", transcript: TRANSCRIPT.text }),
    );
    // The timed segments go along, so notes for long recordings can show times
    expect(generateStudyNotes.mock.calls[0][0].segments[0]).toMatchObject({ start: 0, end: 12.5 });

    // How long each step took is saved for later analysis
    const { timings } = await vi.waitFor(async () => {
      const saved = await Note.findById(queued._id);
      expect(saved.timings?.totalMs).toBeTypeOf("number");
      return saved;
    });
    expect(timings.transcriptMs).toBeGreaterThanOrEqual(0);
    expect(timings.notesMs).toBeGreaterThanOrEqual(0);
    expect(timings.notesParts).toBe(1);

    // The finished note is queued for "Ask your notes" indexing
    expect((await Note.findById(queued._id)).searchIndex.status).toBe("pending");
    // Called just after that save, so it may not have happened yet when the save shows up
    await vi.waitFor(() => expect(wakeIndexer).toHaveBeenCalled());
    expect(timings.totalMs).toBeGreaterThanOrEqual(timings.transcriptMs + timings.notesMs);
    await removed(filePath);
    await removed(`${filePath}.speech.mp3`);
  });

  it("are marked failed with the reason when speech-to-text fails, and still cleaned up", async () => {
    transcribe.mockRejectedValue(new ApiError(502, "Speech-to-text failed (500): boom"));
    const { note: queued, filePath } = await queueUpload();

    wakeWorker();
    const note = await finished(queued._id);

    expect(note.status).toBe("failed");
    expect(note.error).toBe("Speech-to-text failed (500): boom");
    expect(generateStudyNotes).not.toHaveBeenCalled();
    await removed(filePath);
    await removed(`${filePath}.speech.mp3`);
  });

  it("fail clearly when the uploaded file has disappeared", async () => {
    const { note: queued, filePath } = await queueUpload();
    await fs.rm(filePath);

    wakeWorker();
    const note = await finished(queued._id);

    expect(note.status).toBe("failed");
    expect(note.error).toMatch(/no longer available/);
    expect(toSpeechAudio).not.toHaveBeenCalled();
  });

  it("written in parts show progress for each part while the notes are written", async () => {
    // A long recording: the notes step reports 2 parts + the combining step
    generateStudyNotes.mockImplementation(async ({ onProgress }) => {
      onProgress({ done: 0, total: 3 });
      onProgress({ done: 1, total: 3 });
      onProgress({ done: 2, total: 3 });
      return { notes: STUDY_NOTES, parts: 2 };
    });
    const { note: queued } = await queueUpload();
    const updates = watchUpdates(queued._id);

    wakeWorker();
    const note = await finished(queued._id);
    await updates.finished();
    updates.stop();

    expect(note.status).toBe("done");
    const writing = updates.states.filter((u) => u.status === "summarizing").map((u) => u.progress);
    expect(writing).toEqual([70, 79, 89]); // start, then after each finished step
    const progress = updates.states.map((u) => u.progress ?? 0);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));

    const saved = await vi.waitFor(async () => {
      const found = await Note.findById(queued._id);
      expect(found.timings?.notesParts).toBe(2);
      return found;
    });
    expect(saved.timings.notesMs).toBeGreaterThanOrEqual(0);
  });

  it("with no speech finish without calling the AI", async () => {
    transcribe.mockResolvedValue({ ...TRANSCRIPT, text: "", segments: [] });
    const { note: queued } = await queueUpload();

    wakeWorker();
    const note = await finished(queued._id);

    expect(note.status).toBe("done");
    expect(generateStudyNotes).not.toHaveBeenCalled();
    expect(note.searchIndex?.status).toBeUndefined(); // nothing to search
  });
});

describe("notes that already have a transcript", () => {
  it("only regenerate the notes (no speech-to-text)", async () => {
    const queued = await Note.create({
      user: alice.user._id,
      title: "Old lecture",
      sourceType: "audio",
      status: "queued",
      transcript: { text: "Earlier transcript", source: "speech-to-text" },
    });

    wakeWorker();
    const note = await finished(queued._id);

    expect(note.status).toBe("done");
    expect(transcribe).not.toHaveBeenCalled();
    expect(generateStudyNotes).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Old lecture", transcript: "Earlier transcript" }),
    );
  });

  it("fail when a live recording captured no speech", async () => {
    const queued = await Note.create({
      user: alice.user._id,
      title: "Live",
      sourceType: "live",
      status: "queued",
      transcript: { text: "", segments: [] },
    });

    wakeWorker();
    const note = await finished(queued._id);

    expect(note.status).toBe("failed");
    expect(note.error).toMatch(/before any speech/);
  });
});

describe("YouTube links", () => {
  const videoInfo = (fields = {}) => ({
    title: "SQL Joins Explained",
    duration: 600,
    language: "en",
    subtitles: { en: [] },
    automatic_captions: {},
    ...fields,
  });

  it("use the video's captions when it has them (no download, no speech-to-text)", async () => {
    getVideoInfo.mockResolvedValue(videoInfo());
    getCaptions.mockResolvedValue([{ start: 0, end: 5, text: "Welcome to joins" }]);
    const queued = await queueYoutube();

    wakeWorker();
    const note = await finished(queued._id);

    expect(note.status).toBe("done");
    expect(note.title).toBe("SQL Joins Explained"); // the default title is replaced
    expect(note.duration).toBe(600);
    expect(note.transcript).toMatchObject({ text: "Welcome to joins", language: "en", source: "captions" });
    expect(getCaptions).toHaveBeenCalledWith(
      queued.sourceUrl,
      { lang: "en", auto: false },
      // named after the note and this attempt, so attempts never share files
      expect.stringMatching(new RegExp(`${queued._id}\\.[0-9a-f]{8}$`)),
      { signal: expect.any(AbortSignal) },
    );
    expect(path.dirname(getCaptions.mock.calls[0][2])).toBe(env.uploadDir);
    expect(downloadAudio).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("keep a title the user typed", async () => {
    getVideoInfo.mockResolvedValue(videoInfo());
    getCaptions.mockResolvedValue([{ start: 0, end: 5, text: "Welcome" }]);
    const queued = await queueYoutube({ title: "My DBMS revision" });

    wakeWorker();
    expect((await finished(queued._id)).title).toBe("My DBMS revision");
  });

  it.each([
    ["has no captions", () => getVideoInfo.mockResolvedValue(videoInfo({ subtitles: {} }))],
    [
      "has captions that fail to download",
      () => {
        getVideoInfo.mockResolvedValue(videoInfo());
        getCaptions.mockRejectedValue(new Error("HTTP 429"));
      },
    ],
  ])("download the audio and transcribe it when the video %s", async (_label, arrange) => {
    arrange();
    const queued = await queueYoutube();
    const audioFile = path.join(env.uploadDir, `${queued._id}.webm`);
    downloadAudio.mockImplementation(async () => {
      await fs.writeFile(audioFile, "audio");
      return audioFile;
    });

    wakeWorker();
    const note = await finished(queued._id);

    expect(note.status).toBe("done");
    expect(note.transcript.source).toBe("speech-to-text");
    expect(transcribe).toHaveBeenCalledWith(`${audioFile}.speech.mp3`, expect.anything());
    await removed(audioFile);
    await removed(`${audioFile}.speech.mp3`);
  });

  it("refuse videos over the length limit before downloading anything", async () => {
    getVideoInfo.mockResolvedValue(videoInfo({ duration: (env.maxYoutubeMinutes + 1) * 60 }));
    const queued = await queueYoutube();

    wakeWorker();
    const note = await finished(queued._id);

    expect(note.status).toBe("failed");
    expect(note.error).toMatch(/longer than \d+ minutes/);
    expect(getCaptions).not.toHaveBeenCalled();
    expect(downloadAudio).not.toHaveBeenCalled();
  });
});

describe("the queue", () => {
  it("runs at most two jobs at once and processes each job exactly once", async () => {
    let running = 0;
    let maxRunning = 0;
    transcribe.mockImplementation(async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, 100));
      running--;
      return TRANSCRIPT;
    });
    const jobs = await Promise.all([queueUpload(), queueUpload(), queueUpload(), queueUpload()]);

    wakeWorker();
    wakeWorker(); // calling it repeatedly must not start extra jobs
    const notes = await Promise.all(jobs.map(({ note }) => finished(note._id)));

    expect(notes.map((note) => note.status)).toEqual(["done", "done", "done", "done"]);
    expect(maxRunning).toBe(2);
    expect(transcribe).toHaveBeenCalledTimes(4);
    await Promise.all(jobs.map(({ filePath }) => removed(filePath)));
  });
});

// A fake that runs until the worker cancels it (like a long Deepgram request)
function runUntilCancelled(started) {
  return (_file, { signal }) =>
    new Promise((_resolve, reject) => {
      started?.();
      signal.addEventListener("abort", () => reject(signal.reason));
    });
}
const withLease = (noteId) => Note.findById(noteId).select("+lease +filePath");

describe("temporary failures", () => {
  // The retry waits in the queue; tests make it due now instead of waiting 30 s
  const makeRetryDue = (noteId) => Note.updateOne({ _id: noteId }, { $set: { runAfter: new Date(0) } });
  // Waits until the job is back in the queue after attempt number `attempt` failed
  const requeued = (noteId, attempt = 1) =>
    vi.waitFor(
      async () => {
        const note = await withLease(noteId);
        expect(note).toMatchObject({ status: "queued", attempts: attempt });
        expect(note.runAfter).toBeInstanceOf(Date);
        return note;
      },
      { timeout: 5000 },
    );

  it("are retried later, continuing from the step that failed", async () => {
    generateStudyNotes.mockRejectedValueOnce(new ApiError(503, "The free AI models are overloaded right now."));
    const { note: queued, filePath } = await queueUpload();

    wakeWorker();
    const waiting = await requeued(queued._id);

    // Waiting to retry: the reason is shown, the transcript is kept, nothing holds it
    expect(waiting).toMatchObject({ attempts: 1, progress: 0, error: "The free AI models are overloaded right now." });
    expect(waiting.transcript.text).toBe(TRANSCRIPT.text);
    expect(waiting.lease).toBeUndefined();
    const waitMs = waiting.runAfter - Date.now();
    expect(waitMs).toBeGreaterThan(20_000); // about 30 s (+-20%)
    expect(waitMs).toBeLessThanOrEqual(36_000);
    await removed(filePath); // the transcript is saved, so the upload isn't needed any more

    // Not before it's due
    wakeWorker();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(generateStudyNotes).toHaveBeenCalledOnce();

    await makeRetryDue(queued._id);
    wakeWorker();
    const note = await finished(queued._id);

    expect(note.status).toBe("done");
    expect(note.attempts).toBe(2);
    expect(note.error).toBeUndefined();
    expect(transcribe).toHaveBeenCalledOnce(); // the transcript wasn't made again
    expect(generateStudyNotes).toHaveBeenCalledTimes(2);
  });

  it("keep the uploaded file until the retry has transcribed it", async () => {
    transcribe.mockRejectedValueOnce(
      new ApiError(502, "Speech-to-text failed (503): busy", { retryable: true }),
    );
    const { note: queued, filePath } = await queueUpload();

    wakeWorker();
    await requeued(queued._id);
    expect(await fileExists(filePath)).toBe(true);
    const firstAudio = await toSpeechAudio.mock.results[0].value;
    await removed(firstAudio); // the attempt's own converted audio is removed

    await makeRetryDue(queued._id);
    wakeWorker();
    expect((await finished(queued._id)).status).toBe("done");
    await removed(filePath);
  });

  it("network errors are retried too", async () => {
    transcribe.mockRejectedValueOnce(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }));
    const { note: queued } = await queueUpload();

    wakeWorker();
    expect((await requeued(queued._id)).error).toBe("fetch failed");
  });

  it("give up after the last attempt, marking the note failed", async () => {
    generateStudyNotes.mockRejectedValue(new ApiError(503, "Free AI quota reached for now."));
    const { note: queued } = await queueUpload();

    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
      wakeWorker();
      await requeued(queued._id, attempt);
      await makeRetryDue(queued._id);
    }
    wakeWorker();
    const note = await finished(queued._id);

    expect(note).toMatchObject({ status: "failed", error: "Free AI quota reached for now.", attempts: MAX_ATTEMPTS });
    expect(generateStudyNotes).toHaveBeenCalledTimes(MAX_ATTEMPTS);
  });

  it("problems that would happen again fail straight away", async () => {
    transcribe.mockRejectedValue(new ApiError(502, "Speech-to-text failed (400): corrupt audio", { retryable: false }));
    const { note: queued, filePath } = await queueUpload();

    wakeWorker();
    const note = await finished(queued._id);

    expect(note).toMatchObject({ status: "failed", attempts: 1 });
    expect(transcribe).toHaveBeenCalledOnce();
    await removed(filePath);
  });
});

describe("leases", () => {
  it("are held while a job runs and renewed until it finishes", async () => {
    let finishTranscribing;
    transcribe.mockImplementation(() => new Promise((resolve) => (finishTranscribing = () => resolve(TRANSCRIPT))));
    const { note: queued } = await queueUpload();

    wakeWorker();
    await vi.waitFor(() => expect(finishTranscribing).toBeTypeOf("function"));
    const { lease: first } = await withLease(queued._id);
    expect(first.owner).toMatch(/:\d+$/); // host:pid
    expect(first.expiresAt.getTime()).toBeGreaterThan(Date.now());

    // Renewed in the background while the job works (every 250 ms in these tests)
    await vi.waitFor(async () => {
      const { lease } = await withLease(queued._id);
      expect(lease.expiresAt.getTime()).toBeGreaterThan(first.expiresAt.getTime());
      expect(lease.token).toBe(first.token);
    });

    finishTranscribing();
    const note = await finished(queued._id);
    expect(note.status).toBe("done");
    await vi.waitFor(async () => expect((await withLease(queued._id)).lease).toBeUndefined());
  });

  it("stop a job when its note is deleted: the running request is cancelled and files removed", async () => {
    transcribe.mockImplementation(runUntilCancelled());
    const { note: queued, filePath } = await queueUpload();

    wakeWorker();
    await vi.waitFor(() => expect(transcribe).toHaveBeenCalled());
    const { signal } = transcribe.mock.calls[0][1];
    await Note.deleteOne({ _id: queued._id });

    await vi.waitFor(() => expect(signal.aborted).toBe(true)); // noticed at the next renewal
    expect(generateStudyNotes).not.toHaveBeenCalled();
    await removed(filePath);
  });

  it("let another worker take over a job whose worker died, and the old one can't overwrite it", async () => {
    transcribe.mockImplementation(runUntilCancelled());
    const { note: queued, filePath } = await queueUpload();

    wakeWorker();
    await vi.waitFor(() => expect(transcribe).toHaveBeenCalled());
    const { signal } = transcribe.mock.calls[0][1];

    // Another worker took the job over (as if this one had stopped renewing)
    await Note.updateOne(
      { _id: queued._id },
      { $set: { lease: { owner: "other-host:1", token: "other-token", expiresAt: new Date(Date.now() + 60_000) } } },
    );

    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 100)); // let it tidy up
    const note = await withLease(queued._id);
    expect(note.lease.token).toBe("other-token"); // untouched
    expect(note.status).toBe("transcribing");
    expect(note.error).toBeUndefined();
    expect(await fileExists(filePath)).toBe(true); // the new holder still needs the upload
  });

  it("fence off a worker that lost its lease, even before it notices", async () => {
    let finishTranscribing;
    transcribe.mockImplementation(() => new Promise((resolve) => (finishTranscribing = () => resolve(TRANSCRIPT))));
    const { note: queued } = await queueUpload();
    wakeWorker();
    await vi.waitFor(() => expect(finishTranscribing).toBeTypeOf("function"));

    // Taken over, then the old worker gets its transcript at once and tries to save it
    await Note.updateOne({ _id: queued._id }, { $set: { "lease.token": "new-holder" } });
    finishTranscribing();

    await new Promise((resolve) => setTimeout(resolve, 150));
    const note = await withLease(queued._id);
    expect(note.lease.token).toBe("new-holder");
    expect(note.status).toBe("transcribing"); // the old worker's saves were all refused
    expect(note.transcript?.text).toBeFalsy();
    expect(generateStudyNotes).not.toHaveBeenCalled();
  });

  it("are respected: a job another worker is running isn't picked up until its lease runs out", async () => {
    const running = await Note.create({
      user: alice.user._id,
      title: "Running elsewhere",
      sourceType: "audio",
      status: "summarizing",
      progress: 70,
      attempts: 1,
      transcript: { text: "Saved transcript", source: "speech-to-text" },
      lease: { owner: "other-host:1", token: "t1", expiresAt: new Date(Date.now() + 60_000) },
    });

    wakeWorker();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(generateStudyNotes).not.toHaveBeenCalled();
    expect((await Note.findById(running._id)).status).toBe("summarizing");

    // That worker died: its lease runs out, and this worker finishes the job
    await Note.updateOne({ _id: running._id }, { $set: { "lease.expiresAt": new Date(Date.now() - 1000) } });
    wakeWorker();
    const note = await finished(running._id);
    expect(note).toMatchObject({ status: "done", attempts: 2 });
  });

  it("finish a live recording whose server died, from the transcript saved so far", async () => {
    const recording = await Note.create({
      user: alice.user._id,
      title: "Live",
      sourceType: "live",
      status: "recording",
      transcript: { text: "Saved words", segments: [{ start: 0, end: 42.4, text: "Saved words" }] },
      lease: { owner: "api-host:1", token: "rec", expiresAt: new Date(Date.now() - 1000) },
    });

    wakeWorker();
    const note = await finished(recording._id);

    expect(note.status).toBe("done");
    expect(note.duration).toBe(42);
    expect(generateStudyNotes).toHaveBeenCalledWith(expect.objectContaining({ transcript: "Saved words" }));
  });

  it("stop a job that crashed its worker on every attempt", async () => {
    const crashing = await Note.create({
      user: alice.user._id,
      title: "Crashes the worker",
      sourceType: "audio",
      status: "transcribing",
      attempts: MAX_ATTEMPTS,
      lease: { owner: "dead-host:1", token: "t", expiresAt: new Date(Date.now() - 1000) },
    });

    wakeWorker();
    const note = await finished(crashing._id);

    expect(note.status).toBe("failed");
    expect(note.error).toMatch(/kept failing/);
    expect(transcribe).not.toHaveBeenCalled();
  });
});

// Last in this file: after stopWorker, wakeWorker does nothing until startWorker runs again
describe("starting and stopping", () => {
  // No 10-second background polling in tests (lease renewals still run)
  function withoutPolling() {
    const realSetInterval = globalThis.setInterval;
    vi.spyOn(globalThis, "setInterval").mockImplementation((fn, ms, ...args) =>
      ms === 10_000 ? 0 : realSetInterval(fn, ms, ...args),
    );
  }

  afterEach(() => stopWorker({ graceMs: 1000 }));

  it("on startup, resumes jobs a restart interrupted and leaves finished notes alone", async () => {
    withoutPolling();
    // Saved by an older version, which had no leases: treated as interrupted
    const withTranscript = { text: "Saved before the restart", source: "speech-to-text" };
    const interrupted = await Note.create({
      user: alice.user._id,
      title: "Was summarizing",
      sourceType: "audio",
      status: "summarizing",
      progress: 70,
      transcript: withTranscript,
    });
    const alreadyDone = await Note.create({
      user: alice.user._id,
      title: "Finished",
      sourceType: "audio",
      status: "done",
      progress: 100,
      transcript: withTranscript,
    });

    await startWorker();
    expect((await finished(interrupted._id)).status).toBe("done");
    expect(generateStudyNotes).toHaveBeenCalledOnce(); // not for the finished note
    expect((await Note.findById(alreadyDone._id)).updatedAt).toEqual(alreadyDone.updatedAt);
  });

  it("notices new jobs from the database by itself (no call from the API needed)", async () => {
    withoutPolling();
    await startWorker();

    // Queued the way the API (possibly another process) does it: just saved
    const { note: queued } = await queueUpload();

    expect((await finished(queued._id)).status).toBe("done");
  });

  it("on shutdown, lets running jobs finish", async () => {
    withoutPolling();
    let finishTranscribing;
    transcribe.mockImplementation(() => new Promise((resolve) => (finishTranscribing = () => resolve(TRANSCRIPT))));
    await startWorker();
    const { note: queued } = await queueUpload();
    await vi.waitFor(() => expect(finishTranscribing).toBeTypeOf("function"));

    const stopped = stopWorker({ graceMs: 5000 });
    setTimeout(() => finishTranscribing(), 100);
    await stopped;

    expect((await Note.findById(queued._id)).status).toBe("done");
  });

  it("on shutdown, hands unfinished jobs back to the queue and takes no new ones", async () => {
    withoutPolling();
    transcribe.mockImplementation(runUntilCancelled());
    await startWorker();
    const { note: queued, filePath } = await queueUpload();
    await vi.waitFor(() => expect(transcribe).toHaveBeenCalled());
    const { signal } = transcribe.mock.calls[0][1];

    await stopWorker({ graceMs: 200 });

    expect(signal.aborted).toBe(true); // the running request was cancelled
    const note = await withLease(queued._id);
    expect(note).toMatchObject({ status: "queued", progress: 0, attempts: 0 }); // not counted as a failure
    expect(note.lease).toBeUndefined();
    expect(note.error).toBeUndefined();
    expect(await fileExists(filePath)).toBe(true); // kept for whoever continues it

    wakeWorker();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(transcribe).toHaveBeenCalledOnce(); // stopped: nothing new is started
  });
});
