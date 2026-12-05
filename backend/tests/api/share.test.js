import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { Note } from "../../src/models/Note.js";
import { useTestDb } from "../helpers/db.js";
import { createNote, createUser } from "../helpers/factories.js";

useTestDb();

let alice;
let bob;
beforeEach(async () => {
  alice = await createUser();
  bob = await createUser();
});

const share = (user, noteId, body = {}) =>
  request(app).post(`/api/notes/${noteId}/share`).set("Authorization", user.auth).send(body);
const openLink = (token) => request(app).get(`/api/shared/${token}`); // no login

describe("share links", () => {
  it("let anyone with the link read the note, without logging in", async () => {
    const note = await createNote(alice.user, {
      speakerNames: { "Speaker 1": "Prof. Rao" },
      tags: ["dbms"],
    });

    const created = await share(alice, note._id);
    expect(created.status).toBe(201);
    expect(created.body.token).toMatch(/^[\w-]{32}$/);
    expect(created.body.expiresAt).toBeUndefined();

    const res = await openLink(created.body.token);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      title: "Lecture 1",
      sourceType: "audio",
      notes: { summary: "An intro to joins." },
      mindmap: "# Joins\n## Inner join",
      speakerNames: { "Speaker 1": "Prof. Rao" },
    });
    expect(res.body.transcript.segments).toHaveLength(1);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.headers["x-robots-tag"]).toBe("noindex, nofollow");
  });

  it("show only the note itself: nothing about the owner or the app's internals", async () => {
    const note = await createNote(alice.user, { sourceUrl: "my private file name.mp3" });
    const { token } = (await share(alice, note._id)).body;

    const res = await openLink(token);

    expect(Object.keys(res.body).sort()).toEqual(
      ["createdAt", "mindmap", "notes", "sourceType", "speakerNames", "title", "transcript"].sort(),
    );
    expect(JSON.stringify(res.body)).not.toContain(String(alice.user._id));
    expect(JSON.stringify(res.body)).not.toContain(token);
    expect(JSON.stringify(res.body)).not.toContain("private file name");
  });

  it("include the YouTube link for YouTube notes", async () => {
    const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    const note = await createNote(alice.user, { sourceType: "youtube", sourceUrl: url });
    const { token } = (await share(alice, note._id)).body;
    expect((await openLink(token)).body.sourceUrl).toBe(url);
  });

  it("stop working when sharing is stopped, or when a new link replaces them", async () => {
    const note = await createNote(alice.user);
    const first = (await share(alice, note._id)).body.token;
    const second = (await share(alice, note._id)).body.token;

    expect(second).not.toBe(first);
    expect((await openLink(first)).status).toBe(404);
    expect((await openLink(second)).status).toBe(200);

    await request(app).delete(`/api/notes/${note._id}/share`).set("Authorization", alice.auth).expect(204);
    expect((await openLink(second)).status).toBe(404);
  });

  it("can expire", async () => {
    const note = await createNote(alice.user);
    const created = await share(alice, note._id, { expiresInDays: 7 });
    const days = (new Date(created.body.expiresAt) - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(7);

    await Note.updateOne({ _id: note._id }, { $set: { "share.expiresAt": new Date(Date.now() - 1000) } });
    expect((await openLink(created.body.token)).status).toBe(404);
  });

  it("answer the same 404 for any link that doesn't work, so they can't be probed", async () => {
    const answers = await Promise.all([
      openLink("not-a-token"),
      openLink("x".repeat(32)),
      openLink("../../api/notes"),
    ]);
    for (const res of answers) {
      expect(res.status).toBe(404);
    }
    expect(answers[0].body.message).toBe(answers[1].body.message);
  });

  it("can only be made by the owner, for a finished note", async () => {
    const note = await createNote(alice.user);
    expect((await share(bob, note._id)).status).toBe(404);
    expect((await request(app).delete(`/api/notes/${note._id}/share`).set("Authorization", bob.auth)).status).toBe(404);

    const processing = await createNote(alice.user, { status: "transcribing" });
    expect((await share(alice, processing._id)).status).toBe(409);
  });

  it.each([{ expiresInDays: 3 }, { expiresInDays: "7" }, { token: "mine" }])("reject the options %j", async (body) => {
    const note = await createNote(alice.user);
    expect((await share(alice, note._id, body)).status).toBe(400);
  });

  it("show the owner the current link with the note", async () => {
    const note = await createNote(alice.user);
    const { token } = (await share(alice, note._id)).body;
    const res = await request(app).get(`/api/notes/${note._id}`).set("Authorization", alice.auth);
    expect(res.body.share.token).toBe(token);
  });
});

describe("speaker names", () => {
  const TWO_SPEAKERS = {
    text: "Welcome. Thanks.",
    segments: [
      { start: 0, end: 2, text: "Welcome.", speaker: "Speaker 1" },
      { start: 2, end: 4, text: "Thanks.", speaker: "Speaker 2" },
    ],
  };
  const rename = (user, noteId, speakers) =>
    request(app).patch(`/api/notes/${noteId}`).set("Authorization", user.auth).send({ speakers });

  it("can be set and removed, without touching the transcript", async () => {
    const note = await createNote(alice.user, { transcript: TWO_SPEAKERS });

    const named = await rename(alice, note._id, { "Speaker 1": " Prof. Rao ", "Speaker 2": "Asha" });
    expect(named.status).toBe(200);
    expect(named.body.speakerNames).toEqual({ "Speaker 1": "Prof. Rao", "Speaker 2": "Asha" });

    const cleared = await rename(alice, note._id, { "Speaker 2": "" });
    expect(cleared.body.speakerNames).toEqual({ "Speaker 1": "Prof. Rao" });

    const saved = await Note.findById(note._id);
    expect(saved.transcript.segments.map((s) => s.speaker)).toEqual(["Speaker 1", "Speaker 2"]);
    expect(saved.searchIndex?.status).toBeUndefined(); // names aren't searched: no re-index
  });

  it("must be for speakers the recording has", async () => {
    const note = await createNote(alice.user, { transcript: TWO_SPEAKERS });
    const res = await rename(alice, note._id, { "Speaker 7": "Ghost" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/no speaker called "Speaker 7"/);

    expect((await rename(alice, note._id, { "$where": "x" })).status).toBe(400);
    expect((await rename(alice, note._id, { "Speaker 1": "x".repeat(61) })).status).toBe(400);
  });

  it("can't be set on someone else's note", async () => {
    const note = await createNote(alice.user, { transcript: TWO_SPEAKERS });
    expect((await rename(bob, note._id, { "Speaker 1": "Bob" })).status).toBe(404);
  });
});
