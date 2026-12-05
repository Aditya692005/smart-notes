import { describe, expect, it } from "vitest";
import { formatTime } from "./formatTime.js";

describe("formatTime", () => {
  it.each([
    [0, "0:00"],
    [5, "0:05"],
    [75.9, "1:15"], // fractions are dropped, not rounded up
    [600, "10:00"],
    [3600, "1:00:00"],
    [3725, "1:02:05"],
    [undefined, "0:00"],
  ])("%s seconds -> %s", (seconds, expected) => {
    expect(formatTime(seconds)).toBe(expected);
  });
});
