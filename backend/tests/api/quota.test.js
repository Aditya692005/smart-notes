import fs from "node:fs/promises";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { Note } from "../../src/models/Note.js";
import { Usage } from "../../src/models/Usage.js";
import { useDailyJob } from "../../src/services/quota.service.js";
import { useTestDb } from "../helpers/db.js";
import { createNote, createUser } from "../helpers/factories.js";

// This file gets its own upload folder (runs before the imports above), so it can
// check that a refused upload leaves no file behind without other test files interfering
vi.hoisted(() => {
  process.env.UPLOAD_DIR = `${process.env.UPLOAD_DIR}-quota`;
});

vi.mock("../../src/jobs/worker.js", () => ({ wakeWorker: vi.fn(), startWorker: vi.fn() }));

useTestDb();

const LIMIT = 5; // DAILY_JOB_LIMIT in vitest.config.js
const HOUR = 60 * 60 * 1000;

let alice;
beforeAll(() => fs.mkdir(env.uploadDir, { recursive: true }));
beforeEach(async () => {
  alice = await createUser();
});

const addYoutube = (user = alice, url = "https://youtu.be/dQw4w9WgXcQ") =>
  request(app).post("/api/upload/youtube").set("Authorization", user.auth).send({ url });

// Pretend the user already started jobs at these times
function usedAt(user, ...times) {
  return Usage.insertMany(times.map((createdAt) => ({ user: user._id, action: "youtube", createdAt })));
}

describe("daily job limit", () => {
  it(`allows ${LIMIT} jobs per 24 hours, then refuses with 429`, async () => {
    for (let i = 0; i < LIMIT; i++) {
      expect((await addYoutube()).status).toBe(202);
    }
    const refused = await addYoutube();

    expect(refused.status).toBe(429);
    expect(refused.body.message).toMatch(/Daily limit reached \(5 recordings per 24 hours\)/);
    expect(await Note.countDocuments({ user: alice.user._id })).toBe(LIMIT);
  });

  it("says when the next job will be possible", async () => {
    const now = Date.now();
    // The oldest job expires in about 3 hours
    await usedAt(alice.user, ...Array.from({ length: LIMIT }, (_, i) => new Date(now - 21 * HOUR + i * 1000)));

    const refused = await addYoutube();
    expect(refused.body.message).toMatch(/Try again in about 3 hours/);
  });

  it("counts each user separately", async () => {
    const bob = await createUser();
    await usedAt(bob.user, ...Array(LIMIT).fill(new Date()));

    expect((await addYoutube(bob)).status).toBe(429);
    expect((await addYoutube(alice)).status).toBe(202);
  });

  it("ignores jobs older than 24 hours", async () => {
    await usedAt(alice.user, ...Array(LIMIT).fill(new Date(Date.now() - 25 * HOUR)));
    expect((await addYoutube()).status).toBe(202);
  });

  it("doesn't charge for requests that were rejected anyway", async () => {
    for (let i = 0; i < 3; i++) {
      expect((await addYoutube(alice, "https://example.com/not-youtube")).status).toBe(400);
    }
    expect(await Usage.countDocuments({ user: alice.user._id })).toBe(0);
  });

  it("doesn't give quota back when a note is deleted", async () => {
    for (let i = 0; i < LIMIT; i++) await addYoutube();
    const note = await Note.findOne({ user: alice.user._id });
    await request(app).delete(`/api/notes/${note._id}`).set("Authorization", alice.auth);

    expect((await addYoutube()).status).toBe(429);
  });

  it("applies to regenerating notes, which leave the note unchanged when refused", async () => {
    await usedAt(alice.user, ...Array(LIMIT).fill(new Date()));
    const note = await createNote(alice.user);

    const res = await request(app).post(`/api/notes/${note._id}/generate`).set("Authorization", alice.auth);

    expect(res.status).toBe(429);
    expect((await Note.findById(note._id)).status).toBe("done");
  });

  it("applies to uploads, and deletes the refused file", async () => {
    await usedAt(alice.user, ...Array(LIMIT).fill(new Date()));
    const before = await fs.readdir(env.uploadDir);

    const res = await request(app)
      .post("/api/upload/file")
      .set("Authorization", alice.auth)
      .attach("media", Buffer.from("fake audio"), { filename: "talk.mp3", contentType: "audio/mpeg" });

    expect(res.status).toBe(429);
    expect(await fs.readdir(env.uploadDir)).toEqual(before);
    expect(await Note.countDocuments()).toBe(0);
  });

  it("is never exceeded by requests arriving at the same moment", async () => {
    await usedAt(alice.user, ...Array(LIMIT - 2).fill(new Date())); // 2 jobs left

    const results = await Promise.allSettled(Array.from({ length: 6 }, () => useDailyJob(alice.user._id, "live")));

    const allowed = results.filter((result) => result.status === "fulfilled").length;
    expect(allowed).toBeLessThanOrEqual(2);
    expect(await Usage.countDocuments({ user: alice.user._id })).toBeLessThanOrEqual(LIMIT);
  });
});

describe("burst limit", () => {
  it("allows 10 job requests per 10 minutes per user, even rejected ones", async () => {
    for (let i = 0; i < 10; i++) {
      expect((await addYoutube(alice, "https://example.com/x")).status).toBe(400);
    }
    const blocked = await addYoutube();
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/Too many requests/);

    // Another user isn't affected
    const bob = await createUser();
    expect((await addYoutube(bob)).status).toBe(202);
  });
});
