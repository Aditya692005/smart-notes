import fs from "node:fs/promises";
import path from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { User } from "../../src/models/User.js";
import { Note } from "../../src/models/Note.js";
import { NoteChunk } from "../../src/models/NoteChunk.js";
import { Flashcard } from "../../src/models/Flashcard.js";
import { Usage } from "../../src/models/Usage.js";
import { useDailyJob } from "../../src/services/quota.service.js";
import { createDemoAccount, removeExpiredDemoAccounts } from "../../src/services/demo/demo.service.js";
import { SAMPLE_NOTES } from "../../src/services/demo/sampleNotes.js";
import { signToken } from "../../src/utils/token.js";
import { useTestDb } from "../helpers/db.js";
import { createNote, createUser } from "../helpers/factories.js";

useTestDb();

const HOUR_MS = 60 * 60 * 1000;
// Note: the demo route allows 5 new accounts per IP per hour, and every test file has its
// own app, so this file makes at most 5 through HTTP (the rest through the service).
const startDemo = () => request(app).post("/api/auth/demo");
const asUser = (token) => ({ get: (url) => request(app).get(url).set("Authorization", `Bearer ${token}`) });

const saved = { ...env };
afterEach(() => Object.assign(env, saved));

describe("POST /api/auth/demo", () => {
  it("gives a visitor a temporary account with sample notes and flashcards, without signing up", async () => {
    const before = Date.now();
    const res = await startDemo();
    expect(res.status).toBe(201);
    expect(res.body.user.name).toBe("Demo visitor");
    expect(res.body.user.passwordHash).toBeUndefined();
    const expiresAt = new Date(res.body.user.demoExpiresAt).getTime();
    expect(expiresAt - before).toBeGreaterThanOrEqual(24 * HOUR_MS - 1000);
    expect(expiresAt - before).toBeLessThan(24 * HOUR_MS + 60_000);

    const visitor = asUser(res.body.token);
    const list = await visitor.get("/api/notes");
    expect(list.status).toBe(200);
    // newest first, as if made over the last two days
    expect(list.body.notes.map((n) => n.title)).toEqual([
      "How vaccines train the immune system",
      "Product sync: mobile app launch",
      "DBMS Lecture 7: Joins, Keys and Normalisation",
    ]);
    expect(list.body.notes.every((n) => n.status === "done")).toBe(true);

    const meeting = await visitor.get(`/api/notes/${list.body.notes[1]._id}`);
    expect(meeting.body.speakerNames).toEqual({ "Speaker 1": "Priya", "Speaker 2": "Marcus", "Speaker 3": "Elena" });
    expect(meeting.body.timings).toBeUndefined(); // not real jobs: kept out of the benchmark

    // 2 of the lecture's 7 cards were already studied and come back in 3 days
    const due = await visitor.get("/api/flashcards/due");
    expect(due.body.due).toBe(10);
    expect(new Date(due.body.nextDueAt).getTime() - before).toBeGreaterThan(3 * 24 * HOUR_MS - 60_000);

    // queued for search indexing, so "Ask your notes" works on them
    const userId = res.body.user._id;
    expect(await Note.countDocuments({ user: userId, "searchIndex.status": "pending" })).toBe(3);
  });

  it("gives every visitor their own account", async () => {
    const [first, second] = await Promise.all([startDemo(), startDemo()]);
    expect(first.body.user._id).not.toBe(second.body.user._id);

    const firstNotes = (await asUser(first.body.token).get("/api/notes")).body.notes;
    const secondNotes = (await asUser(second.body.token).get("/api/notes")).body.notes;
    expect(firstNotes).toHaveLength(3);
    expect(secondNotes).toHaveLength(3);
    const ids = new Set([...firstNotes, ...secondNotes].map((n) => n._id));
    expect(ids.size).toBe(6);
    expect(await Flashcard.countDocuments({ user: first.body.user._id })).toBe(12);
  });

  it("can't be logged into with a password", async () => {
    const user = await createDemoAccount();
    const res = await request(app).post("/api/auth/login").send({ email: user.email, password: "anything" });
    expect(res.status).toBe(401);
  });

  it("deletes demo accounts that ran out whenever a new one is made", async () => {
    const old = await createDemoAccount(new Date(Date.now() - 25 * HOUR_MS));
    expect(await Note.countDocuments({ user: old._id })).toBe(3);

    expect((await startDemo()).status).toBe(201);
    expect(await User.exists({ _id: old._id })).toBeNull();
    expect(await Note.countDocuments({ user: old._id })).toBe(0);
  });

  it("refuses new demo accounts when the limit of accounts at once is reached", async () => {
    env.demoMaxAccounts = 2;
    await createDemoAccount();
    await createDemoAccount();
    const res = await startDemo();
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/demo is full/);
    expect(await User.countDocuments()).toBe(2);
  });

  it("can be turned off", async () => {
    env.demoEnabled = false;
    const res = await startDemo();
    expect(res.status).toBe(404);
    expect(await User.countDocuments()).toBe(0);
  });
});

describe("demo accounts that ran out", () => {
  it("can't be used any more, even before they are deleted", async () => {
    const user = await createDemoAccount();
    const token = signToken(user._id);
    expect((await asUser(token).get("/api/notes")).status).toBe(200);

    await User.updateOne({ _id: user._id }, { demoExpiresAt: new Date(Date.now() - 1000) });
    const res = await asUser(token).get("/api/notes");
    expect(res.status).toBe(401);
  });

  it("are deleted with everything in them; other accounts are left alone", async () => {
    // (in this order: making an account deletes the ones that ran out)
    const current = await createDemoAccount();
    const expired = await createDemoAccount(new Date(Date.now() - 25 * HOUR_MS));
    const { user: regular } = await createUser();
    await createNote(regular);

    // an upload still waiting in the queue, with its file on disk
    await fs.mkdir(env.uploadDir, { recursive: true });
    const filePath = path.join(env.uploadDir, `demo-test-${Date.now()}.mp3`);
    await fs.writeFile(filePath, "audio");
    await Note.create({ user: expired._id, title: "Upload", sourceType: "audio", status: "queued", filePath });
    const note = await Note.findOne({ user: expired._id });
    await NoteChunk.create({ user: expired._id, note: note._id, kind: "summary", order: 0, text: "x", model: "m", hash: "h" });
    await Usage.create({ user: expired._id, action: "upload" });

    expect(await removeExpiredDemoAccounts()).toBe(1);

    expect(await User.exists({ _id: expired._id })).toBeNull();
    for (const Model of [Note, NoteChunk, Flashcard, Usage]) {
      expect(await Model.countDocuments({ user: expired._id })).toBe(0);
    }
    await expect(fs.access(filePath)).rejects.toThrow();

    expect(await Note.countDocuments({ user: current._id })).toBe(3);
    expect(await Flashcard.countDocuments({ user: current._id })).toBe(12);
    expect(await Note.countDocuments({ user: regular._id })).toBe(1);
  });
});

describe("demo daily limits", () => {
  it("are smaller than a regular account's, with a message that says so", async () => {
    const demo = await createDemoAccount();
    const { user: regular } = await createUser();

    for (let i = 0; i < env.demoDailyJobLimit; i++) await useDailyJob(demo._id, "upload");
    await expect(useDailyJob(demo._id, "youtube")).rejects.toMatchObject({
      statusCode: 429,
      message: "The demo allows 3 recordings and AI jobs. Create an account to make more.",
    });

    // a regular account still gets DAILY_JOB_LIMIT (5 in tests)
    for (let i = 0; i < 5; i++) await useDailyJob(regular._id, "upload");
    await expect(useDailyJob(regular._id, "upload")).rejects.toMatchObject({ statusCode: 429 });
  });
});

// The sample notes are written by hand: check they are shaped like the pipeline's output,
// so every feature (clickable times, speakers, flashcards) works on them
describe("sample notes", () => {
  const toSeconds = (time) => time.split(":").reduce((total, part) => total * 60 + Number(part), 0);

  it.each(SAMPLE_NOTES.map((sample) => [sample.title, sample]))("%s has a consistent transcript", (_, sample) => {
    const { segments, text } = sample.transcript;
    expect(text).toBe(segments.map((s) => s.text).join(" "));
    segments.forEach((s, i) => {
      expect(s.end).toBeGreaterThan(s.start);
      if (i > 0) expect(s.start).toBe(segments[i - 1].end);
    });
    expect(segments.at(-1).end).toBe(sample.duration);

    // every named speaker speaks
    const speakers = new Set(segments.map((s) => s.speaker));
    for (const label of Object.keys(sample.speakerNames ?? {})) expect(speakers.has(label)).toBe(true);
  });

  it("part headings start where a transcript line starts and end where the next part starts", () => {
    const lecture = SAMPLE_NOTES[0];
    const ranges = [...lecture.notes.markdown.matchAll(/^## .*\((\d[\d:]*) - (\d[\d:]*)\)$/gm)].map((m) => [
      toSeconds(m[1]),
      toSeconds(m[2]),
    ]);
    expect(ranges).toHaveLength(3);
    const starts = new Set(lecture.transcript.segments.map((s) => s.start));
    ranges.forEach(([start, end], i) => {
      expect(starts.has(start)).toBe(true);
      expect(end).toBe(i + 1 < ranges.length ? ranges[i + 1][0] : lecture.duration);
    });
  });

  it("flashcards fit the card limits", () => {
    for (const card of SAMPLE_NOTES.flatMap((s) => s.flashcards)) {
      expect(card.front.length).toBeLessThanOrEqual(500);
      expect(card.back.length).toBeLessThanOrEqual(2000);
    }
  });
});
