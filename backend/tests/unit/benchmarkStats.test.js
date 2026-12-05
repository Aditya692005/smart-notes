import { describe, expect, it } from "vitest";
import {
  buildReport,
  formatMs,
  formatReport,
  formatSpeed,
  percentile,
  toJob,
} from "../../scripts/benchmarkStats.js";

const note = (sourceType, source, duration, timings) => ({
  sourceType,
  duration,
  transcript: { source },
  timings,
});

const NOTES = [
  // YouTube with captions: fast transcript
  note("youtube", "captions", 600, { transcriptMs: 2000, notesMs: 8000, notesParts: 1, totalMs: 10_000 }),
  note("youtube", "auto-captions", 1200, { transcriptMs: 4000, notesMs: 16_000, notesParts: 1, totalMs: 20_000 }),
  // YouTube without captions and uploads: speech-to-text
  note("youtube", "speech-to-text", 3600, { transcriptMs: 40_000, notesMs: 20_000, notesParts: 1, totalMs: 60_000 }),
  note("audio", "speech-to-text", 300, { transcriptMs: 5000, notesMs: 5000, notesParts: 1, totalMs: 10_000 }),
  note("video", "speech-to-text", 5400, { transcriptMs: 60_000, notesMs: 60_000, notesParts: 3, totalMs: 120_000 }),
  // live: already transcribed, so no transcript time
  note("live", "speech-to-text", 900, { notesMs: 9000, notesParts: 1, totalMs: 9000 }),
  // no timings (e.g. demo samples, or failed): left out
  note("audio", "speech-to-text", 300, undefined),
];

describe("percentile (nearest rank)", () => {
  it("picks the value at or above p% of the values", () => {
    const values = [5, 1, 4, 2, 3];
    expect(percentile(values, 50)).toBe(3);
    expect(percentile(values, 90)).toBe(5);
    expect(percentile(values, 0)).toBe(1);
    expect(percentile([10, 20], 50)).toBe(10);
    expect(percentile([], 50)).toBeNull();
  });
});

describe("buildReport", () => {
  const report = buildReport(NOTES);

  it("ignores notes without timings", () => {
    expect(toJob(NOTES.at(-1))).toBeNull();
    expect(report.total.jobs).toBe(6);
    expect(report.total.audioMinutes).toBe((600 + 1200 + 3600 + 300 + 5400 + 900) / 60);
  });

  it("groups jobs by where the transcript came from", () => {
    const byName = Object.fromEntries(report.paths.map((row) => [row.name, row]));
    expect(byName["YouTube, captions"]).toMatchObject({ jobs: 2, medianTranscriptMs: 2000, medianTotalMs: 10_000 });
    expect(byName["YouTube, audio + speech-to-text"]).toMatchObject({ jobs: 1, medianTranscriptMs: 40_000 });
    expect(byName["Uploaded audio / video"]).toMatchObject({ jobs: 2, medianTotalMs: 10_000, p90TotalMs: 120_000 });
    // live jobs only write notes: no transcript time
    expect(byName["Live recording (notes only)"]).toMatchObject({ jobs: 1, medianTranscriptMs: null, medianNotesMs: 9000 });
  });

  it("measures speed as recording length / processing time", () => {
    const captions = report.paths.find((row) => row.name === "YouTube, captions");
    // 600 s in 10 s = 60x, 1200 s in 20 s = 60x
    expect(captions.medianSpeed).toBe(60);
    const uploads = report.paths.find((row) => row.name === "Uploaded audio / video");
    // 300 s in 10 s = 30x, 5400 s in 120 s = 45x
    expect(uploads.medianSpeed).toBe(30);
  });

  it("compares single-call notes with map-reduce notes", () => {
    expect(report.notes).toEqual([
      expect.objectContaining({ name: "One AI call", jobs: 5, medianParts: 1, medianNotesMs: 9000 }),
      expect.objectContaining({ name: "Map-reduce (in parts)", jobs: 1, medianParts: 3, medianNotesMs: 60_000 }),
    ]);
  });

  it("leaves out groups with no jobs", () => {
    const onlyLive = buildReport([NOTES[5]]);
    expect(onlyLive.paths.map((row) => row.name)).toEqual(["Live recording (notes only)"]);
    expect(onlyLive.notes.map((row) => row.name)).toEqual(["One AI call"]);
  });
});

describe("formatReport", () => {
  it("prints Markdown tables", () => {
    const text = formatReport(buildReport(NOTES), { days: 30 });
    expect(text).toContain("## Benchmark: 6 finished jobs in the last 30 days, 200 minutes of recordings");
    expect(text).toContain("| YouTube, captions | 2 | 10.0 min | 2.0 s | 8.0 s | 10.0 s | 20.0 s | 60x |");
    expect(text).toContain("| Live recording (notes only) | 1 | 15.0 min | - | 9.0 s | 9.0 s | 9.0 s | 100x |");
    expect(text).toContain("| Map-reduce (in parts) | 1 | 90.0 min | 3 | 1 min 00 s |");
  });

  it("explains what to do when there is nothing to measure", () => {
    expect(formatReport(buildReport([]))).toMatch(/No finished jobs with timings yet/);
  });

  it("formats times and speeds", () => {
    expect(formatMs(860)).toBe("0.9 s");
    expect(formatMs(125_000)).toBe("2 min 05 s");
    expect(formatMs(null)).toBe("-");
    expect(formatSpeed(4.25)).toBe("4.3x");
    expect(formatSpeed(42.4)).toBe("42x");
  });
});
