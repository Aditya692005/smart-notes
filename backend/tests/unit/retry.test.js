import { describe, expect, it } from "vitest";
import { MAX_ATTEMPTS, isRetryable, retryDelayMs } from "../../src/jobs/retry.js";
import { ApiError } from "../../src/utils/ApiError.js";

describe("isRetryable", () => {
  it.each([
    ["AI quota reached (503)", new ApiError(503, "Free AI quota reached"), true],
    ["rate limited (429)", new ApiError(429, "Too many requests"), true],
    ["gateway timeout (504)", new ApiError(504, "Timed out"), true],
    ["video too long (422)", new ApiError(422, "Videos longer than 180 minutes aren't supported"), false],
    ["file gone (410)", new ApiError(410, "The uploaded file is no longer available"), false],
    ["API key rejected (502)", new ApiError(502, "AI service rejected the request"), false],
    ["error that says it is retryable", new ApiError(502, "Speech-to-text failed (503)", { retryable: true }), true],
    ["error that says it isn't", new ApiError(503, "Overloaded", { retryable: false }), false],
    ["fetch with no response", Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }), true],
    ["DNS lookup failed", Object.assign(new Error("getaddrinfo EAI_AGAIN"), { code: "EAI_AGAIN" }), true],
    ["database unreachable", Object.assign(new Error("no primary"), { name: "MongoServerSelectionError" }), true],
    ["a bug in our code", new TypeError("Cannot read properties of undefined"), false],
  ])("%s -> %s", (_label, err, expected) => {
    expect(isRetryable(err)).toBe(expected);
  });
});

describe("retryDelayMs", () => {
  it("doubles each attempt, starting at 30 s", () => {
    const middle = () => 0.5; // no jitter
    expect([1, 2, 3].map((attempt) => retryDelayMs(attempt, middle))).toEqual([30_000, 60_000, 120_000]);
  });

  it("adds up to 20% jitter either way, so retries don't all happen at once", () => {
    expect(retryDelayMs(1, () => 0)).toBe(24_000);
    expect(retryDelayMs(1, () => 1)).toBe(36_000);
  });

  it("never waits more than about 10 minutes", () => {
    expect(retryDelayMs(20, () => 1)).toBe(12 * 60_000);
  });

  it("gives a job a few tries, not unlimited", () => {
    expect(MAX_ATTEMPTS).toBeGreaterThanOrEqual(3);
    expect(MAX_ATTEMPTS).toBeLessThanOrEqual(5);
  });
});
