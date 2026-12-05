import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { useTestDb } from "../helpers/db.js";

vi.mock("../../src/jobs/worker.js", () => ({ wakeWorker: vi.fn(), startWorker: vi.fn() }));

// Its own file: the limiter counts per test file (each file loads the app fresh),
// so using it up here doesn't break the other auth tests.
useTestDb();

describe("login rate limit", () => {
  it("blocks the 21st attempt within 15 minutes", async () => {
    const attempt = () =>
      request(app).post("/api/auth/login").send({ email: "a@example.com", password: "guess-123" });

    for (let i = 0; i < 20; i++) {
      expect((await attempt()).status).toBe(401);
    }
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/Too many attempts/);
  });
});
