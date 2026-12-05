import { describe, expect, it } from "vitest";
import { buildChunks, chunkHash } from "../../src/services/search/chunks.js";

const note = (fields = {}) => ({
  title: "DBMS lecture",
  notes: { summary: "Joins.", keyPoints: ["Inner joins match"], actionItems: [], keywords: ["join", "SQL"] },
  transcript: {
    text: "a b c",
    segments: Array.from({ length: 30 }, (_, i) => ({ start: i * 10, end: i * 10 + 10, text: `Segment ${i} `.padEnd(100, "x") })),
  },
  ...fields,
});

describe("buildChunks", () => {
  it("makes one summary piece, then transcript pieces of about 1200 characters with their times", () => {
    const chunks = buildChunks(note());

    expect(chunks[0]).toEqual({
      kind: "summary",
      order: 0,
      text: "Title: DBMS lecture\nJoins.\nKey points:\n- Inner joins match\nKeywords: join, SQL",
    });
    const transcript = chunks.slice(1);
    expect(transcript.length).toBeGreaterThanOrEqual(3);
    expect(transcript.every((c) => c.kind === "transcript" && c.text.length <= 1200)).toBe(true);
    expect(transcript[0].start).toBe(0);
    expect(transcript.at(-1).end).toBe(300);
    expect(chunks.map((c) => c.order)).toEqual([...chunks.keys()]);
  });

  it("has no summary piece before notes are written", () => {
    const chunks = buildChunks(note({ notes: undefined }));
    expect(chunks.every((c) => c.kind === "transcript")).toBe(true);
  });

  it("keeps very long recordings to at most about 400 pieces", () => {
    const text = "word ".repeat(200_000); // ~1 MB of text, ~17 hours of speech
    const chunks = buildChunks(note({ transcript: { text, segments: [] } }));
    expect(chunks.length).toBeLessThanOrEqual(402);
  });
});

describe("chunkHash", () => {
  it("is the same for the same model and text, and differs otherwise", () => {
    expect(chunkHash("m1", "text")).toBe(chunkHash("m1", "text"));
    expect(chunkHash("m1", "text")).not.toBe(chunkHash("m2", "text"));
    expect(chunkHash("m1", "text")).not.toBe(chunkHash("m1", "text."));
  });
});
