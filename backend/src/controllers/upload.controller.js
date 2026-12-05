import fs from "node:fs/promises";
import path from "node:path";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/ApiError.js";
import { getMediaKind } from "../middleware/upload.middleware.js";
import { parseYoutubeUrl, YOUTUBE_DEFAULT_TITLE } from "../services/youtube.service.js";
import { useDailyJob } from "../services/quota.service.js";

// POST /api/upload/file  (multipart: media=<file>, title=<optional>)
// Saves the file and queues it; the background worker does the processing.
export async function uploadFile(req, res) {
  if (!req.file) throw new ApiError(400, "No file uploaded");

  // Browsers send file names as UTF-8, multer reads them as latin1
  const originalName = Buffer.from(req.file.originalname, "latin1").toString("utf8");
  const title = req.body.title?.trim() || path.parse(originalName).name;

  let note;
  try {
    await useDailyJob(req.userId, "upload");
    note = await Note.create({
      user: req.userId,
      title,
      sourceType: getMediaKind(req.file),
      sourceUrl: originalName,
      status: "queued",
      progress: 0,
      filePath: req.file.path,
    });
  } catch (err) {
    await fs.rm(req.file.path, { force: true }); // nobody will process it (e.g. daily limit reached)
    throw err;
  }

  // No need to call the worker: it follows the database and sees the queued note
  res.status(202).json(note); // 202 Accepted: "received, working on it"
}

// POST /api/upload/youtube  (JSON: { url, title? })
// Queues the video; the worker fetches captions or audio in the background.
export async function uploadYoutube(req, res) {
  const url = parseYoutubeUrl(req.body.url);
  if (!url) throw new ApiError(400, "Please enter a valid YouTube video link");
  await useDailyJob(req.userId, "youtube");

  const note = await Note.create({
    user: req.userId,
    title: req.body.title?.trim() || YOUTUBE_DEFAULT_TITLE,
    sourceType: "youtube",
    sourceUrl: url,
    status: "queued",
    progress: 0,
  });

  // No need to call the worker: it follows the database and sees the queued note
  res.status(202).json(note);
}
