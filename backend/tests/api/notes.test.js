import fs from "node:fs/promises";
import path from "node:path";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { Note } from "../../src/models/Note.js";
import { useTestDb } from "../helpers/db.js";
import { createNote, createUser } from "../helpers/factories.js";


useTestDb();

// Two users in every test, to check that neither can touch the other's notes
let alice;
let bob;
beforeEach(async () => {
  vi.clearAllMocks();
  alice = await createUser();
  bob = await createUser();
});

describe("auth on /api/notes", () => {
  it("rejects requests without a login", async () => {
    const res = await request(app).get("/api/notes");
    expect(res.status).toBe(401);
  });
});

describe("GET /api/notes", () => {
  const list = (query = {}, user = alice) =>
    request(app).get("/api/notes").query(query).set("Authorization", user.auth);

  it("lists only my notes, newest first, without the heavy fields", async () => {
    await createNote(alice.user, { title: "Older", createdAt: new Date("2026-01-01") });
    await createNote(alice.user, { title: "Newer", createdAt: new Date("2026-02-01") });
    await createNote(bob.user, { title: "Bob's" });

    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body.notes.map((note) => note.title)).toEqual(["Newer", "Older"]);
    expect(res.body.notes[0].transcript).toBeUndefined();
    expect(res.body.notes[0].notes).toBeUndefined();
    expect(res.body.nextCursor).toBeNull(); // everything fit on one page
  });

  it("pages through all notes with the cursor, without repeats or gaps", async () => {
    // 7 notes, 3 of them created in the same millisecond (the cursor must handle ties)
    const sameTime = new Date("2026-03-01T10:00:00Z");
    for (let i = 1; i <= 7; i++) {
      await createNote(alice.user, {
        title: `Note ${i}`,
        createdAt: i <= 3 ? sameTime : new Date(sameTime.getTime() + i * 1000),
      });
    }

    const seen = [];
    let cursor;
    let pages = 0;
    do {
      const res = await list({ limit: 3, ...(cursor && { cursor }) });
      expect(res.status).toBe(200);
      expect(res.body.notes.length).toBeLessThanOrEqual(3);
      seen.push(...res.body.notes.map((note) => note.title));
      cursor = res.body.nextCursor;
      pages++;
    } while (cursor);

    expect(pages).toBe(3);
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
    expect(seen.slice(0, 4)).toEqual(["Note 7", "Note 6", "Note 5", "Note 4"]);
  });

  it("searches titles case-insensitively, treating symbols literally", async () => {
    await createNote(alice.user, { title: "Intro to C++" });
    await createNote(alice.user, { title: "C basics" });
    await createNote(alice.user, { title: "DBMS: Joins" });
    await createNote(bob.user, { title: "Bob's C++ notes" });

    const cpp = await list({ q: "c++" });
    expect(cpp.body.notes.map((note) => note.title)).toEqual(["Intro to C++"]);

    const joins = await list({ q: "  JOINS " });
    expect(joins.body.notes.map((note) => note.title)).toEqual(["DBMS: Joins"]);

    const regexLike = await list({ q: ".*" });
    expect(regexLike.body.notes).toEqual([]);
  });

  it("filters by source", async () => {
    await createNote(alice.user, { title: "Audio", sourceType: "audio" });
    await createNote(alice.user, { title: "Video", sourceType: "video" });
    await createNote(alice.user, { title: "Tube", sourceType: "youtube", sourceUrl: "https://youtu.be/x" });
    await createNote(alice.user, { title: "Mic", sourceType: "live" });

    const titles = async (source) => (await list({ source })).body.notes.map((note) => note.title).sort();
    expect(await titles("upload")).toEqual(["Audio", "Video"]);
    expect(await titles("youtube")).toEqual(["Tube"]);
    expect(await titles("live")).toEqual(["Mic"]);
    expect(await titles("all")).toHaveLength(4);
  });

  it.each([
    [{ limit: 0 }],
    [{ limit: 51 }],
    [{ limit: "ten" }],
    [{ source: "podcast" }],
    [{ cursor: "not-a-cursor" }],
    [{ cursor: Buffer.from('["2026-01-01", "bad-id"]').toString("base64url") }],
    [{ q: "x".repeat(101) }],
  ])("rejects bad query %o with 400", async (query) => {
    const res = await list(query);
    expect(res.status).toBe(400);
  });
});

describe("GET /api/notes/:id", () => {
  it("returns my note in full", async () => {
    const note = await createNote(alice.user);
    const res = await request(app).get(`/api/notes/${note._id}`).set("Authorization", alice.auth);
    expect(res.status).toBe(200);
    expect(res.body.transcript.text).toMatch(/joins/);
    expect(res.body.filePath).toBeUndefined();
  });

  it("answers 404 for someone else's note, the same as a missing one", async () => {
    const note = await createNote(bob.user);
    const res = await request(app).get(`/api/notes/${note._id}`).set("Authorization", alice.auth);
    expect(res.status).toBe(404);
  });

  it("answers 400 for an invalid id", async () => {
    const res = await request(app).get("/api/notes/not-an-id").set("Authorization", alice.auth);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Invalid id");
  });
});

describe("PATCH /api/notes/:id", () => {
  const patch = (note, body, user = alice) =>
    request(app).patch(`/api/notes/${note._id}`).set("Authorization", user.auth).send(body);

  it("renames a note without touching its other fields", async () => {
    const note = await createNote(alice.user);
    const res = await patch(note, { title: "  Joins, part 1  " });

    expect(res.status).toBe(200);
    expect(res.body.title).toBe("Joins, part 1");
    expect(res.body.notes.summary).toBe("An intro to joins.");
    expect(res.body.mindmap).toBe("# Joins\n## Inner join");
  });

  it("changes only the notes fields that were sent", async () => {
    const note = await createNote(alice.user);
    const res = await patch(note, { notes: { summary: "New summary" } });

    expect(res.status).toBe(200);
    expect(res.body.notes).toMatchObject({
      summary: "New summary",
      markdown: "## Joins\n- inner join", // kept
      keyPoints: ["Joins combine tables"], // kept
      keywords: ["join"], // kept
    });
  });

  it("updates several fields at once", async () => {
    const note = await createNote(alice.user);
    const res = await patch(note, {
      title: "Renamed",
      mindmap: "# New map",
      tags: [" dbms ", "exam"],
      notes: { keyPoints: ["One", "Two"] },
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: "Renamed", mindmap: "# New map", tags: ["dbms", "exam"] });
    expect(res.body.notes.keyPoints).toEqual(["One", "Two"]);
  });

  it.each([
    ["an empty title", { title: "   " }, /Title can't be empty/],
    ["a title that is too long", { title: "x".repeat(201) }, /Title is too long/],
    ["a field that can't be edited", { status: "done" }, /Unrecognized key/],
    ["changing the owner", { user: "000000000000000000000000" }, /Unrecognized key/],
    ["an unknown notes field", { notes: { secret: "x" } }, /Unrecognized key/],
    ["a wrong type", { notes: { keyPoints: "not a list" } }, /.+/],
    ["a huge summary", { notes: { summary: "x".repeat(5001) } }, /Summary is too long/],
    ["an empty body", {}, /Nothing to update/],
  ])("rejects %s", async (_label, body, message) => {
    const note = await createNote(alice.user);
    const res = await patch(note, body);

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
    const unchanged = await Note.findById(note._id);
    expect(unchanged.title).toBe("Lecture 1");
    expect(unchanged.status).toBe("done");
  });

  it("can't edit someone else's note", async () => {
    const note = await createNote(bob.user);
    const res = await patch(note, { title: "Hacked" });

    expect(res.status).toBe(404);
    expect((await Note.findById(note._id)).title).toBe("Lecture 1");
  });
});

describe("DELETE /api/notes/:id", () => {
  it("deletes my note", async () => {
    const note = await createNote(alice.user);
    const res = await request(app).delete(`/api/notes/${note._id}`).set("Authorization", alice.auth);
    expect(res.status).toBe(204);
    expect(await Note.exists({ _id: note._id })).toBeNull();
  });

  it("can't delete someone else's note", async () => {
    const note = await createNote(bob.user);
    const res = await request(app).delete(`/api/notes/${note._id}`).set("Authorization", alice.auth);
    expect(res.status).toBe(404);
    expect(await Note.exists({ _id: note._id })).not.toBeNull();
  });

  it("removes the uploaded file of a note still waiting in the queue", async () => {
    await fs.mkdir(env.uploadDir, { recursive: true });
    const filePath = path.join(env.uploadDir, `delete-test-${Date.now()}.mp3`);
    await fs.writeFile(filePath, "fake audio");
    const note = await createNote(alice.user, { status: "queued", transcript: undefined, filePath });

    const res = await request(app).delete(`/api/notes/${note._id}`).set("Authorization", alice.auth);

    expect(res.status).toBe(204);
    await expect(fs.access(filePath)).rejects.toThrow();
  });
});

describe("POST /api/notes/:id/generate", () => {
  it("queues a finished note to regenerate its notes", async () => {
    const note = await createNote(alice.user);
    const res = await request(app)
      .post(`/api/notes/${note._id}/generate`)
      .set("Authorization", alice.auth);

    expect(res.status).toBe(202);
    expect(res.body.status).toBe("queued");
  });

  it("starts the retry count afresh for the new job", async () => {
    const note = await createNote(alice.user, {
      status: "failed",
      error: "The free AI models are overloaded right now.",
      attempts: 4,
      runAfter: new Date(),
    });
    await request(app).post(`/api/notes/${note._id}/generate`).set("Authorization", alice.auth).expect(202);

    const queued = await Note.findById(note._id);
    expect(queued).toMatchObject({ status: "queued", attempts: 0 });
    expect(queued.runAfter).toBeUndefined();
    expect(queued.error).toBeUndefined();
  });

  it("refuses a note without a transcript", async () => {
    const note = await createNote(alice.user, { transcript: undefined, status: "failed" });
    const res = await request(app)
      .post(`/api/notes/${note._id}/generate`)
      .set("Authorization", alice.auth);
    expect(res.status).toBe(400);
  });

  it("refuses a note that is still being processed", async () => {
    const note = await createNote(alice.user, { status: "summarizing" });
    const res = await request(app)
      .post(`/api/notes/${note._id}/generate`)
      .set("Authorization", alice.auth);
    expect(res.status).toBe(409);
  });

  it("can't regenerate someone else's note", async () => {
    const note = await createNote(bob.user);
    const res = await request(app)
      .post(`/api/notes/${note._id}/generate`)
      .set("Authorization", alice.auth);
    expect(res.status).toBe(404);
  });
});
