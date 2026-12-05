import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { User } from "../../src/models/User.js";
import { Note } from "../../src/models/Note.js";
import { useTestDb } from "../helpers/db.js";
import { createUser } from "../helpers/factories.js";

vi.mock("../../src/jobs/worker.js", () => ({ wakeWorker: vi.fn(), startWorker: vi.fn() }));

useTestDb();

const alice = { name: "Alice", email: "alice@example.com", password: "correct-horse-1" };

function register(body) {
  return request(app).post("/api/auth/register").send(body);
}

function login(body) {
  return request(app).post("/api/auth/login").send(body);
}

describe("POST /api/auth/register", () => {
  it("creates an account and returns a token, without the password hash", async () => {
    const res = await register(alice);

    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ name: "Alice", email: "alice@example.com" });
    expect(res.body.user.passwordHash).toBeUndefined();

    const saved = await User.findOne({ email: alice.email }).select("+passwordHash");
    expect(saved.passwordHash).not.toBe(alice.password); // stored hashed
  });

  it("stores the email trimmed and lowercased", async () => {
    const res = await register({ ...alice, email: "  Alice@Example.COM " });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe("alice@example.com");
  });

  it("rejects a second account with the same email, in any letter case", async () => {
    await register(alice);
    const res = await register({ ...alice, email: "ALICE@example.com" });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already exists/);
  });

  it.each([
    [{ ...alice, email: "not-an-email" }, /valid email/],
    [{ ...alice, password: "short" }, /at least 8 characters/],
    [{ ...alice, name: "   " }, /Name is required/],
    [{}, /required/],
  ])("rejects invalid input %#", async (body, message) => {
    const res = await register(body);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
  });

  it("gives the very first account the notes created before accounts existed", async () => {
    // An old note without an owner (inserted directly, skipping schema validation)
    await Note.collection.insertOne({ title: "Old note", sourceType: "audio", status: "done" });

    const res = await register(alice);
    const note = await Note.findOne({ title: "Old note" });
    expect(String(note.user)).toBe(res.body.user._id);
  });
});

describe("POST /api/auth/login", () => {
  it("returns a token for the right password", async () => {
    await register(alice);
    const res = await login({ email: "ALICE@example.com", password: alice.password });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.email).toBe(alice.email);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    await register(alice);
    const wrongPassword = await login({ email: alice.email, password: "wrong-password" });
    const unknownEmail = await login({ email: "nobody@example.com", password: "whatever-1" });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    // Same message, so the response doesn't reveal which emails have accounts
    expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
  });
});

describe("GET /api/auth/me", () => {
  it("returns the logged-in user", async () => {
    const { token } = (await register(alice)).body;
    const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(alice.email);
  });

  it.each([
    ["no header", undefined],
    ["a malformed header", "Token abc"],
    ["a forged token", "Bearer not.a.real.token"],
  ])("rejects %s with 401", async (_label, header) => {
    const req = request(app).get("/api/auth/me");
    if (header) req.set("Authorization", header);
    const res = await req;
    expect(res.status).toBe(401);
  });

  it("rejects the token of a deleted account", async () => {
    const { user, auth } = await createUser();
    await User.deleteOne({ _id: user._id });

    const res = await request(app).get("/api/auth/me").set("Authorization", auth);
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/no longer exists/);
  });
});

describe("unknown routes", () => {
  it("answer with a JSON 404", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/Route not found/);
  });
});
