import { describe, expect, it } from "vitest";
import { STATUS_LABELS, isProcessing } from "./status.js";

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
