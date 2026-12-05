import { execFile } from "node:child_process";
import crypto from "node:crypto";
import { promisify } from "node:util";
import { ApiError } from "../utils/ApiError.js";

const run = promisify(execFile);

// Convert any audio/video file to a small speech-friendly MP3:
// no video, mono, 16 kHz, 32 kbps. Returns the output path (unique per call, so two
// attempts at the same job never write the same file).
// options.signal (AbortSignal) stops FFmpeg, e.g. when the note is deleted.
export async function toSpeechAudio(inputPath, { signal } = {}) {
  const outputPath = `${inputPath}.${crypto.randomUUID().slice(0, 8)}.speech.mp3`;
  const args = [
    "-y",                 // overwrite output if it exists
    "-i", inputPath,
    "-vn",                // drop video
    "-ac", "1",           // mono
    "-ar", "16000",       // 16 kHz sample rate
    "-b:a", "32k",        // bitrate
    outputPath,
  ];

  try {
    await run("ffmpeg", args, { timeout: 10 * 60 * 1000, signal });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    if (err.code === "ENOENT") {
      throw new Error("FFmpeg is not installed or not on PATH");
    }
    if (err.stderr?.includes("does not contain any stream")) {
      throw new ApiError(422, "This file has no audio track");
    }
    // otherwise ffmpeg's reason is the last line of stderr
    const reason = err.stderr?.trim().split("\n").slice(-1)[0] || err.message;
    throw new ApiError(422, `Could not read audio from this file: ${reason}`);
  }

  return outputPath;
}
