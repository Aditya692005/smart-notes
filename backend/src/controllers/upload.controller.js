import fs from "node:fs/promises";
import path from "node:path";
import { Note } from "../models/Note.js";
import { ApiError } from "../utils/ApiError.js";
import { getMediaKind } from "../middleware/upload.middleware.js";
import { toSpeechAudio } from "../services/media.service.js";
import { transcribe } from "../services/stt/index.js";
import { addNotesToNote } from "../services/notes.service.js";

// POST /api/upload/file  (multipart: media=<file>, title=<optional>)
export async function uploadFile(req, res) {
  if (!req.file) throw new ApiError(400, "No file uploaded");

  // Browsers send file names as UTF-8, multer reads them as latin1
  const originalName = Buffer.from(req.file.originalname, "latin1").toString("utf8");
  const title = req.body.title?.trim() || path.parse(originalName).name;
  const sourceType = getMediaKind(req.file);

  const tempFiles = [req.file.path];
  let note;

  try {
    note = await Note.create({
      title,
      sourceType,
      sourceUrl: originalName,
      status: "extracting",
      progress: 10,
    });

    // 1. Audio/video -> small mono MP3
    const audioPath = await toSpeechAudio(req.file.path);
    tempFiles.push(audioPath);

    note.status = "transcribing";
    note.progress = 40;
    await note.save();

    // 2. MP3 -> text
    const result = await transcribe(audioPath);

    note.transcript = {
      text: result.text,
      language: result.language,
      segments: result.segments,
    };
    note.duration = result.duration;

    // 3. Text -> study notes + mindmap (skipped if no speech was found)
    if (result.text) {
      await addNotesToNote(note);
    } else {
      note.status = "done";
      note.progress = 100;
      await note.save();
    }

    res.status(201).json(note);
  } catch (err) {
    if (!note) throw err; // failed before the note existed (e.g. DB down)

    // Keep the note, marked as failed, so the user can see what went wrong
    note.status = "failed";
    note.error = err.message;
    await note.save().catch(() => {});
    throw new ApiError(err.statusCode || 500, err.message);
  } finally {
    // Always remove temp files, whether it worked or not
    await Promise.all(tempFiles.map((file) => fs.rm(file, { force: true })));
  }
}
