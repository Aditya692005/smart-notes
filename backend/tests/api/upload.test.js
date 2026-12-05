import fs from "node:fs/promises";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { Note } from "../../src/models/Note.js";
import { wakeWorker } from "../../src/jobs/worker.js";
import { useTestDb } from "../helpers/db.js";
import { createUser } from "../helpers/factories.js";

vi.mock("../../src/jobs/worker.js", () => ({ wakeWorker: vi.fn(), startWorker: vi.fn() }));

useTestDb();

let alice;
beforeEach(async () => {
  vi.clearAllMocks();
  alice = await createUser();
});

// Deletes the file a test upload left on disk (the worker would normally do this)
async function cleanUp(noteId) {
  const note = await Note.findById(noteId).select("+filePath");
  if (note?.filePath) await fs.rm(note.filePath, { force: true });
}

describe("POST /api/upload/file", () => {
  it("rejects requests without a login", async () => {
    const res = await request(app)
      .post("/api/upload/file")
      .attach("media", Buffer.from("x"), { filename: "a.mp3", contentType: "audio/mpeg" });
    expect(res.status).toBe(401);
  });

  it("saves an audio file and queues it for processing", async () => {
    const res = await request(app)
      .post("/api/upload/file")
      .set("Authorization", alice.auth)
      .attach("media", Buffer.from("fake audio"), { filename: "DBMS Lecture.mp3", contentType: "audio/mpeg" });

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ title: "DBMS Lecture", sourceType: "audio", status: "queued" });
    expect(res.body.filePath).toBeUndefined(); // server path never sent to the browser
    expect(wakeWorker).toHaveBeenCalledOnce();

    // The file is on disk, under a random name, waiting for the worker
    const note = await Note.findById(res.body._id).select("+filePath");
    expect(note.filePath).not.toContain("DBMS Lecture");
    await expect(fs.readFile(note.filePath, "utf8")).resolves.toBe("fake audio");
    await cleanUp(note._id);
  });

  it("uses the title from the form when given", async () => {
    const res = await request(app)
      .post("/api/upload/file")
      .set("Authorization", alice.auth)
      .field("title", "  My title ")
      .attach("media", Buffer.from("x"), { filename: "a.mp3", contentType: "audio/mpeg" });
    expect(res.body.title).toBe("My title");
    await cleanUp(res.body._id);
  });

  it("recognises a video by its extension when the browser sends a generic type", async () => {
    const res = await request(app)
      .post("/api/upload/file")
      .set("Authorization", alice.auth)
      .attach("media", Buffer.from("x"), { filename: "class.mkv", contentType: "application/octet-stream" });
    expect(res.status).toBe(202);
    expect(res.body.sourceType).toBe("video");
    await cleanUp(res.body._id);
  });

  it("rejects files that aren't audio or video", async () => {
    const res = await request(app)
      .post("/api/upload/file")
      .set("Authorization", alice.auth)
      .attach("media", Buffer.from("hello"), { filename: "notes.txt", contentType: "text/plain" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Only audio or video/);
    expect(await Note.countDocuments()).toBe(0);
  });

  it("rejects a request without a file", async () => {
    const res = await request(app).post("/api/upload/file").set("Authorization", alice.auth);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("No file uploaded");
  });

  it("rejects files over the size limit with 413", async () => {
    const tooBig = Buffer.alloc(1.5 * 1024 * 1024); // limit is 1 MB in tests
    const res = await request(app)
      .post("/api/upload/file")
      .set("Authorization", alice.auth)
      .attach("media", tooBig, { filename: "big.mp3", contentType: "audio/mpeg" });
    expect(res.status).toBe(413);
    expect(await Note.countDocuments()).toBe(0);
  });
});

describe("POST /api/upload/youtube", () => {
  it("queues a valid link, stored in the standard form", async () => {
    const res = await request(app)
      .post("/api/upload/youtube")
      .set("Authorization", alice.auth)
      .send({ url: "https://youtu.be/dQw4w9WgXcQ?t=42" });

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      sourceType: "youtube",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: "YouTube video", // replaced by the real title once the worker looks it up
      status: "queued",
    });
    expect(wakeWorker).toHaveBeenCalledOnce();
  });

  it("rejects a link that isn't a YouTube video", async () => {
    const res = await request(app)
      .post("/api/upload/youtube")
      .set("Authorization", alice.auth)
      .send({ url: "https://example.com/video" });
    expect(res.status).toBe(400);
    expect(wakeWorker).not.toHaveBeenCalled();
  });
});
