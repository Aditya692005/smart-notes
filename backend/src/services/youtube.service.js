import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

const run = promisify(execFile);

// Used until the real video title is known (the worker replaces it)
export const YOUTUBE_DEFAULT_TITLE = "YouTube video";

// Accepts youtube.com/watch?v=ID, youtu.be/ID, /shorts/ID, /embed/ID, /live/ID
const YOUTUBE_ID = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/;

export function parseYoutubeUrl(url) {
  const match = YOUTUBE_ID.exec(url ?? "");
  return match ? `https://www.youtube.com/watch?v=${match[1]}` : null;
}

// yt-dlp failures that are about the connection, not the video: worth retrying later
const TEMPORARY_FAILURE = /HTTP Error (429|5\d\d)|timed? ?out|temporar|connection|network|urlopen error/i;

async function ytdlp(args, timeoutMs, signal) {
  try {
    const { stdout } = await run(
      env.ytdlpPath,
      // YouTube needs a JavaScript runtime; reuse the Node.js that runs this server
      ["--no-playlist", "--no-warnings", "--js-runtimes", `node:${process.execPath}`, ...args],
      {
        timeout: timeoutMs,
        maxBuffer: 50 * 1024 * 1024, // video info JSON can be several MB
        signal, // cancel, e.g. when the note is deleted
      },
    );
    return stdout;
  } catch (err) {
    if (err.name === "AbortError") throw err;
    if (err.code === "ENOENT") {
      throw new ApiError(500, "yt-dlp is not installed or not on PATH");
    }
    // yt-dlp's reason is on the last "ERROR:" line, e.g. "Video unavailable" / "Private video"
    const reason =
      err.stderr?.split("\n").reverse().find((line) => line.startsWith("ERROR:"))?.replace(/^ERROR:\s*(\[[^\]]+\]\s*\w+:\s*)?/, "") ||
      err.message;
    throw new ApiError(422, `YouTube: ${reason.trim()}`, {
      retryable: Boolean(err.killed) || TEMPORARY_FAILURE.test(reason), // killed = took too long
    });
  }
}

// Title, duration, language and which caption tracks exist
// options.signal (AbortSignal) cancels it; the same for the other yt-dlp calls below.
export async function getVideoInfo(url, { signal } = {}) {
  const info = JSON.parse(await ytdlp(["--dump-single-json", url], 2 * 60 * 1000, signal));
  if (info.is_live || info.live_status === "is_upcoming") {
    throw new ApiError(422, "Live streams and upcoming premieres can't be processed");
  }
  return info;
}

// Prefer human-made captions, then YouTube's auto-generated ones, in the video's language.
// Language codes vary ("en-US" video, "en" captions), so match on the base language too.
export function pickCaptionTrack(info) {
  const auto = info.automatic_captions || {};
  const spokenAuto = Object.keys(auto).find((key) => key.endsWith("-orig"));
  // Language unknown: the "-orig" auto track is the one actually spoken
  if (!info.language && spokenAuto) return { lang: spokenAuto, auto: true };

  const lang = info.language || "en";
  const base = lang.split("-")[0];
  const manualKeys = Object.keys(info.subtitles || {});

  const manual =
    manualKeys.find((key) => key === lang) ||
    manualKeys.find((key) => key === base) ||
    manualKeys.find((key) => key.startsWith(`${base}-`));
  if (manual) return { lang: manual, auto: false };

  // Auto captions are offered translated into many languages; "-orig" is the spoken one
  const autoKey = [`${lang}-orig`, `${base}-orig`, lang, base].find((key) => auto[key]) || spokenAuto;
  if (autoKey) return { lang: autoKey, auto: true };

  return null;
}

// Downloads one caption track and turns it into transcript segments
export async function getCaptions(url, track, outputBase, { signal } = {}) {
  await ytdlp(
    [
      "--skip-download",
      track.auto ? "--write-auto-subs" : "--write-subs",
      "--sub-langs", track.lang,
      "--sub-format", "json3",
      "-o", outputBase,
      url,
    ],
    2 * 60 * 1000,
    signal,
  );
  const file = `${outputBase}.${track.lang}.json3`;
  try {
    return parseJson3(JSON.parse(await fs.readFile(file, "utf8")));
  } finally {
    await fs.rm(file, { force: true });
  }
}

// Downloads the best audio-only stream; returns the file path
export async function downloadAudio(url, outputBase, { signal } = {}) {
  const stdout = await ytdlp(
    [
      "-f", "bestaudio/best",
      "-o", `${outputBase}.%(ext)s`,
      "--no-simulate",
      "--print", "after_move:filepath",
      url,
    ],
    30 * 60 * 1000,
    signal,
  );
  return stdout.trim().split("\n").pop();
}

// YouTube's json3 captions are many tiny timed pieces; group them into
// readable ~15-second segments like the speech-to-text output.
export function parseJson3(data) {
  const pieces = (data.events || [])
    .filter((event) => event.segs)
    .map((event) => ({
      start: event.tStartMs / 1000,
      end: (event.tStartMs + (event.dDurationMs || 0)) / 1000,
      text: event.segs.map((seg) => seg.utf8).join("").replace(/\s+/g, " ").trim(),
    }))
    .filter((piece) => piece.text);

  const segments = [];
  for (const piece of pieces) {
    const last = segments.at(-1);
    if (last && piece.start - last.start < 15) {
      last.text = `${last.text} ${piece.text}`;
      last.end = Math.max(last.end, piece.end);
    } else {
      segments.push({ ...piece });
    }
  }
  return segments;
}
