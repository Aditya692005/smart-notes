import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { isShuttingDown, onShutdown } from "../../src/utils/shutdown.js";

// Uses its own file: once shut down, this module stays "shutting down"
describe("graceful shutdown", () => {
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {});
  const listenersBefore = process.listeners("SIGTERM").length;
  afterAll(() => {
    // remove the handlers this test added to the test process
    for (const signal of ["SIGTERM", "SIGINT"]) {
      process.listeners(signal).slice(signal === "SIGTERM" ? listenersBefore : 0).forEach((l) => process.off(signal, l));
    }
    exit.mockRestore();
  });

  it("on SIGTERM, reports unhealthy, runs the steps once, then exits cleanly; a second signal exits at once", async () => {
    let finishSteps;
    const steps = vi.fn(() => new Promise((resolve) => (finishSteps = resolve)));
    onShutdown(steps, { timeoutMs: 60_000 });
    expect((await request(app).get("/api/health")).status).toBe(200);

    process.emit("SIGTERM");

    // Draining: the host stops sending traffic here
    expect(isShuttingDown()).toBe(true);
    const health = await request(app).get("/api/health");
    expect(health.status).toBe(503);
    expect(health.body.status).toBe("shutting down");
    expect(steps).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled(); // still waiting for the steps

    finishSteps();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));

    process.emit("SIGINT"); // e.g. pressing Ctrl+C again
    expect(exit).toHaveBeenLastCalledWith(1);
    expect(steps).toHaveBeenCalledOnce();
  });
});
