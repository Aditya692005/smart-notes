import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../../src/config/env.js";
import { Note } from "../../src/models/Note.js";
import { noteEvents } from "../../src/events/noteEvents.js";
import { startWorker, wakeWorker } from "../../src/jobs/worker.js";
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

beforeAll(() => fs.mkdir(env.uploadDir, { recursive: true }));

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

// Temp files are removed just after the final save, so wait for that too
function removed(file) {
  return vi.waitFor(async () => expect(await fileExists(file)).toBe(false), { timeout: 5000 });
}

describe("uploaded files", () => {
  it("go through every stage to a finished note, then the files are removed", async () => {
    const { note: queued, filePath } = await queueUpload();
    const updates = [];
    const listener = ({ note }) => String(note._id) === String(queued._id) && updates.push(note);
    noteEvents.on("update", listener);

    wakeWorker();
    const note = await finished(queued._id);
    noteEvents.off("update", listener);

    expect(note.status).toBe("done");
    expect(note.progress).toBe(100);
    expect(note.transcript).toMatchObject({ text: TRANSCRIPT.text, language: "en", source: "speech-to-text" });
    expect(note.transcript.segments[0].speaker).toBe("Speaker 1");
    expect(note.duration).toBe(12.5);
    expect(note.notes.toObject()).toMatchObject({ summary: "About joins.", actionItems: ["Read chapter 4"] });
    expect(note.mindmap).toBe("# Joins\n## Inner");
    expect(note.filePath).toBeUndefined();

    // The browser was told about each stage, with progress only going up
    expect(updates.map((u) => u.status)).toEqual(["extracting", "transcribing", "summarizing", "done"]);
    const progress = updates.map((u) => u.progress);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));

    expect(toSpeechAudio).toHaveBeenCalledWith(filePath);
    expect(transcribe).toHaveBeenCalledWith(`${filePath}.speech.mp3`);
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
    const updates = [];
    const listener = ({ note }) => String(note._id) === String(queued._id) && updates.push(note);
    noteEvents.on("update", listener);

    wakeWorker();
    const note = await finished(queued._id);
    noteEvents.off("update", listener);

    expect(note.status).toBe("done");
    const writing = updates.filter((u) => u.status === "summarizing").map((u) => u.progress);
    expect(writing).toEqual([70, 70, 79, 89]); // start, then after each finished step
    const progress = updates.map((u) => u.progress);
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
      path.join(env.uploadDir, String(queued._id)),
    );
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
    expect(transcribe).toHaveBeenCalledWith(`${audioFile}.speech.mp3`);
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

  it("on startup, resumes jobs a restart interrupted and leaves finished notes alone", async () => {
    vi.spyOn(globalThis, "setInterval").mockReturnValue(0); // no background polling in tests
    const withTranscript = { text: "Saved before the restart", source: "speech-to-text" };
    const interrupted = await Note.create({
      user: alice.user._id,
      title: "Was summarizing",
      sourceType: "audio",
      status: "summarizing",
      progress: 70,
      transcript: withTranscript,
    });
    const liveCutOff = await Note.create({
      user: alice.user._id,
      title: "Was recording",
      sourceType: "live",
      status: "recording",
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
    const [first, second] = await Promise.all([finished(interrupted._id), finished(liveCutOff._id)]);

    expect(first.status).toBe("done");
    expect(second.status).toBe("done");
    expect(generateStudyNotes).toHaveBeenCalledTimes(2); // not for the finished note
    expect((await Note.findById(alreadyDone._id)).updatedAt).toEqual(alreadyDone.updatedAt);
  });
});
