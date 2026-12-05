import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import {
  fuseRankings,
  textSearchPipeline,
  vectorSearchPipeline,
} from "../../src/services/search/search.service.js";

const userId = new mongoose.Types.ObjectId();
const noteId = new mongoose.Types.ObjectId();

// The Atlas queries can't run on the in-memory test database, so check what is sent.
// Most important: every query is limited to the user's own pieces.
describe("Atlas Vector Search query", () => {
  it("is pre-filtered by user and the current embedding model", () => {
    const [stage] = vectorSearchPipeline({ userId, vector: [0.1, 0.2], limit: 8 });
    expect(stage.$vectorSearch).toMatchObject({
      index: "chunk_vectors",
      path: "embedding",
      queryVector: [0.1, 0.2],
      limit: 8,
      filter: { user: userId, model: "test-embedding-model" },
    });
    expect(stage.$vectorSearch.numCandidates).toBeGreaterThanOrEqual(100);
  });

  it("also by note when asking about one note, and never returns the vectors", () => {
    const pipeline = vectorSearchPipeline({ userId, noteId, vector: [1], limit: 4 });
    expect(pipeline[0].$vectorSearch.filter).toEqual({ user: userId, note: noteId, model: "test-embedding-model" });
    expect(pipeline).toContainEqual({ $unset: "embedding" });
  });
});

describe("Atlas Search (full-text) query", () => {
  it("is filtered by user (and note), tolerating small typos", () => {
    const [stage, limit] = textSearchPipeline({ userId, noteId, query: "normalisation", limit: 10 });
    expect(stage.$search.index).toBe("chunk_text");
    expect(stage.$search.compound.filter).toEqual([
      { equals: { path: "user", value: userId } },
      { equals: { path: "note", value: noteId } },
    ]);
    expect(stage.$search.compound.must[0].text).toMatchObject({ query: "normalisation", path: "text" });
    expect(stage.$search.compound.must[0].text.fuzzy.maxEdits).toBe(1);
    expect(limit).toEqual({ $limit: 10 });
  });
});

describe("fuseRankings (Reciprocal Rank Fusion)", () => {
  const piece = (id) => ({ _id: id, text: id });

  it("puts pieces found both ways first, and keeps the best of the rest", () => {
    const fused = fuseRankings(
      { meaning: [piece("a"), piece("b"), piece("c")], words: [piece("c"), piece("d")] },
      3,
    );
    // c is found both ways; a is first by meaning; b and d are both second in their list
    expect(fused.map((p) => p._id).slice(0, 2)).toEqual(["c", "a"]);
    expect(["b", "d"]).toContain(fused[2]._id);
    expect(fused[0].matchedBy).toEqual(["meaning", "words"]);
  });

  it("uses only the order in each list, not the raw scores", () => {
    const fused = fuseRankings(
      { meaning: [{ ...piece("a"), score: 0.2 }], words: [{ ...piece("b"), score: 900 }] },
      2,
    );
    expect(fused[0].score).toBeCloseTo(fused[1].score); // both ranked first in their list
  });

  it("handles empty lists", () => {
    expect(fuseRankings({ meaning: [], words: [] }, 5)).toEqual([]);
  });
});
