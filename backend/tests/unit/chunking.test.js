import { describe, expect, it } from "vitest";
import { splitTranscript } from "../../src/services/llm/chunking.js";
import { formatTimestamp } from "../../src/utils/formatTimestamp.js";

// `count` back-to-back timed segments of `length` characters each, 10 seconds apiece
function timedSegments(count, length = 100) {
  return Array.from({ length: count }, (_, i) => ({
    start: i * 10,
    end: (i + 1) * 10,
    text: `s${i} `.padEnd(length, "x"),
  }));
}
const joined = (segments) => segments.map((segment) => segment.text).join(" ");

describe("splitTranscript", () => {
  it("keeps a short transcript in one part with its time range", () => {
    const segments = timedSegments(3);
    const parts = splitTranscript({ text: joined(segments), segments }, { maxChars: 1000 });

    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ start: 0, end: 30, timeRange: "0:00 - 0:30" });
    expect(parts[0].text.split("\n")).toEqual(segments.map((segment) => segment.text));
  });

  it("splits at segment boundaries into parts of about equal size, all text kept in order", () => {
    const segments = timedSegments(30); // ~3030 characters
    const parts = splitTranscript({ text: joined(segments), segments }, { maxChars: 1000 });

    expect(parts).toHaveLength(4);
    const sizes = parts.map((part) => part.text.length);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(1000);
    expect(Math.min(...sizes)).toBeGreaterThan(Math.max(...sizes) / 2); // no tiny last part

    // Every segment exactly once, in order, never cut
    expect(parts.flatMap((part) => part.text.split("\n"))).toEqual(segments.map((segment) => segment.text));

    // Each part knows where it is in the recording, and the parts follow each other
    expect(parts[0].start).toBe(0);
    expect(parts.at(-1).end).toBe(300);
    for (let i = 1; i < parts.length; i++) expect(parts[i].start).toBe(parts[i - 1].end);
  });

  it("writes hour-long times as h:mm:ss", () => {
    const segments = [
      { start: 3590, end: 3725, text: "a".repeat(80) },
      { start: 3725, end: 3800, text: "b".repeat(80) },
    ];
    const parts = splitTranscript({ text: joined(segments), segments }, { maxChars: 100 });
    expect(parts.map((part) => part.timeRange)).toEqual(["59:50 - 1:02:05", "1:02:05 - 1:03:20"]);
  });

  it("splits plain text (no segments) at sentence ends, without times", () => {
    const sentences = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is about databases.`);
    const parts = splitTranscript({ text: sentences.join(" ") }, { maxChars: 500 });

    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.text.length).toBeLessThanOrEqual(500);
      expect(part.text).toMatch(/\.$/); // ends on a full sentence
      expect(part.timeRange).toBeUndefined();
    }
    expect(parts.flatMap((part) => part.text.split("\n"))).toEqual(sentences);
  });

  it("uses the full text when the segments cover only part of it", () => {
    const text = "First sentence here. Second sentence here. Third sentence here.";
    const segments = [{ start: 0, end: 2, text: "First sentence here." }];
    const parts = splitTranscript({ text, segments }, { maxChars: 1000 });

    expect(parts).toHaveLength(1);
    expect(parts[0].text).toBe("First sentence here.\nSecond sentence here.\nThird sentence here.");
    expect(parts[0].timeRange).toBeUndefined();
  });

  it("cuts speech with no punctuation at spaces, never inside a word", () => {
    const words = Array.from({ length: 300 }, (_, i) => `word${i}`);
    const parts = splitTranscript({ text: words.join(" ") }, { maxChars: 400 });

    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part.text.length).toBeLessThanOrEqual(400);
    expect(parts.flatMap((part) => part.text.split(/\s+/))).toEqual(words);
  });

  it("cuts a very long timed segment into pieces that keep its times", () => {
    const segments = [{ start: 60, end: 600, text: Array.from({ length: 200 }, () => "lorem").join(" ") }];
    const parts = splitTranscript({ text: segments[0].text, segments }, { maxChars: 300 });

    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.text.length).toBeLessThanOrEqual(300);
      expect(part.timeRange).toBe("1:00 - 10:00");
    }
  });

  it("cuts languages written without spaces anywhere, keeping every character", () => {
    const text = "数据库".repeat(400); // 1200 characters, no spaces or sentence ends
    const parts = splitTranscript({ text }, { maxChars: 500 });

    expect(parts.length).toBe(3);
    for (const part of parts) expect(part.text.length).toBeLessThanOrEqual(500);
    expect(parts.map((part) => part.text).join("")).toBe(text);
  });

  it("returns nothing for an empty transcript", () => {
    expect(splitTranscript({ text: "", segments: [] }, { maxChars: 100 })).toEqual([]);
  });
});

describe("formatTimestamp", () => {
  it.each([
    [0, "0:00"],
    [65.9, "1:05"],
    [3599, "59:59"],
    [3725, "1:02:05"],
    [undefined, "0:00"],
  ])("%s seconds -> %s", (seconds, expected) => {
    expect(formatTimestamp(seconds)).toBe(expected);
  });
});
