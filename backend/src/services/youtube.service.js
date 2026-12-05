import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";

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

// Optional (YTDLP_COOKIES_FILE): cookies of a signed-in YouTube account, in the
// cookies.txt format, so YouTube serves a server it would otherwise block (cloud hosts).
// yt-dlp writes refreshed cookies back to the file, and the original may be read-only
// (e.g. a secret file on Render), so yt-dlp gets a private copy made on first use.
let cookies = null; // { source, copy }

export async function cookieArgs() {
  if (!env.ytdlpCookiesFile) return [];
  if (cookies?.source !== env.ytdlpCookiesFile) {
    const copy = path.join(os.tmpdir(), `smartnotes-youtube-cookies-${process.pid}.txt`);
    try {
      await fs.copyFile(env.ytdlpCookiesFile, copy);
      await fs.chmod(copy, 0o600); // only this server's user can read it
    } catch (err) {
      throw new ApiError(500, `The YouTube cookies file (YTDLP_COOKIES_FILE) can't be read: ${err.code || err.message}`, {
        retryable: false,
      });
    }
    cookies = { source: env.ytdlpCookiesFile, copy };
  }
  return ["--cookies", cookies.copy];
}

async function ytdlp(args, timeoutMs, signal) {
  const cookieOptions = await cookieArgs();
  try {
    const { stdout } = await run(
      env.ytdlpPath,
      // YouTube needs a JavaScript runtime; reuse the Node.js that runs this server
      ["--no-playlist", "--no-warnings", "--js-runtimes", `node:${process.execPath}`, ...cookieOptions, ...args],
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
    const error = ytdlpError(err);
    if (error.message === YOUTUBE_BLOCKED_MESSAGE && cookieOptions.length) {
      logger.warn("YouTube refused the cookies in YTDLP_COOKIES_FILE; export fresh ones");
    }
    throw error;
  }
}

// YouTube asks servers in data centres (e.g. Render, AWS) to sign in, so from there
// most videos can't be fetched at all. Nothing to retry; tell the user what works instead.
const BLOCKED = /sign in to confirm|not a bot/i;
export const YOUTUBE_BLOCKED_MESSAGE =
  "YouTube is blocking this server (it often blocks cloud hosting). Download the video's " +
  "audio and upload it instead, or run SmartNotes on your own computer.";

// A failed yt-dlp run -> an ApiError with the reason, and whether trying later could help
export function ytdlpError(err) {
  // yt-dlp's reason is on the last "ERROR:" line, e.g. "Video unavailable" / "Private video"
  const reason =
    err.stderr?.split("\n").reverse().find((line) => line.startsWith("ERROR:"))?.replace(/^ERROR:\s*(\[[^\]]+\]\s*\w+:\s*)?/, "") ||
    err.message;
  if (BLOCKED.test(reason)) return new ApiError(422, YOUTUBE_BLOCKED_MESSAGE, { retryable: false });
  return new ApiError(422, `YouTube: ${reason.trim()}`, {
    retryable: Boolean(err.killed) || TEMPORARY_FAILURE.test(reason), // killed = took too long
  });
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
