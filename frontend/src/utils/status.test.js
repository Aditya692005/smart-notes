import { describe, expect, it } from "vitest";
import { STATUS_LABELS, isProcessing, isWaitingToRetry } from "./status.js";

describe("isProcessing", () => {
  it.each(["recording", "queued", "extracting", "transcribing", "summarizing"])("%s is processing", (status) => {
    expect(isProcessing(status)).toBe(true);
  });

  it.each(["done", "failed", undefined])("%s is not processing", (status) => {
    expect(isProcessing(status)).toBe(false);
  });

  it("has a label for every status", () => {
    for (const status of ["recording", "queued", "extracting", "transcribing", "summarizing", "done", "failed"]) {
      expect(STATUS_LABELS[status]).toEqual(expect.any(String));
    }
  });
});

describe("isWaitingToRetry", () => {
  it("is true for a note queued again after a temporary problem", () => {
    expect(isWaitingToRetry({ status: "queued", error: "Overloaded", runAfter: "2026-12-05T10:01:00Z" })).toBe(true);
  });

  it.each([
    ["a new queued note", { status: "queued" }],
    ["a failed note", { status: "failed", error: "Bad file" }],
    ["a running note", { status: "transcribing", progress: 35 }],
    ["no note yet", undefined],
  ])("is false for %s", (_label, note) => {
    expect(isWaitingToRetry(note)).toBe(false);
  });
});
