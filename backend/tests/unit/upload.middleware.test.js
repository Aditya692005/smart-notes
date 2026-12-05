import { describe, expect, it } from "vitest";
import { getMediaKind } from "../../src/middleware/upload.middleware.js";

describe("getMediaKind", () => {
  it.each([
    ["audio/mpeg", "talk.mp3", "audio"],
    ["video/mp4", "class.mp4", "video"],
    // MIME type wins over the extension
    ["audio/webm", "recording.webm", "audio"],
    // Generic MIME type: decided by the extension, in any letter case
    ["application/octet-stream", "lecture.M4A", "audio"],
    ["application/octet-stream", "lecture.MOV", "video"],
    ["application/octet-stream", "slides.pdf", null],
    ["text/plain", "notes.txt", null],
  ])("%s + %s -> %s", (mimetype, originalname, expected) => {
    expect(getMediaKind({ mimetype, originalname })).toBe(expected);
  });
});
