import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";

vi.mock("../../src/jobs/worker.js", () => ({ wakeWorker: vi.fn(), startWorker: vi.fn() }));

describe("every response", () => {
  it("carries the standard security headers (helmet)", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.headers["x-powered-by"]).toBeUndefined(); // doesn't advertise Express
  });

  it("gets a new request id, sent back in X-Request-Id", async () => {
    const first = await request(app).get("/api/health");
    const second = await request(app).get("/api/health");
    expect(first.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(second.headers["x-request-id"]).not.toBe(first.headers["x-request-id"]);
  });

  it("keeps a request id the caller sent, so logs can be matched across services", async () => {
    const res = await request(app).get("/api/health").set("X-Request-Id", "frontend-abc_123");
    expect(res.headers["x-request-id"]).toBe("frontend-abc_123");
  });

  it("replaces a request id that could mess up the logs", async () => {
    const res = await request(app).get("/api/health").set("X-Request-Id", "bad id\twith spaces");
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("lets the browser read the request id across origins", async () => {
    const res = await request(app).get("/api/health").set("Origin", "http://localhost:5173");
    expect(res.headers["access-control-expose-headers"]).toContain("X-Request-Id");
  });
});
