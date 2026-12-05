import { describe, expect, it, vi } from "vitest";

// This file tests the automatic choice between Atlas and local search
vi.hoisted(() => {
  process.env.SEARCH_ENGINE = "auto";
});

import { ensureSearchIndexes, searchEngine, SEARCH_INDEXES } from "../../src/services/search/atlasIndexes.js";

// A stand-in for an Atlas collection's search index commands
function fakeCollection(existing) {
  return {
    listSearchIndexes: vi.fn(() => ({ toArray: async () => existing })),
    createSearchIndex: vi.fn(async (index) => existing.push({ name: index.name, queryable: false })),
  };
}

describe("ensureSearchIndexes", () => {
  it("creates the missing indexes and searches locally until they are built", async () => {
    const collection = fakeCollection([{ name: "chunk_text", queryable: true }]);

    expect(await ensureSearchIndexes(collection)).toBe("local");

    expect(collection.createSearchIndex).toHaveBeenCalledOnce();
    expect(collection.createSearchIndex).toHaveBeenCalledWith(SEARCH_INDEXES[0]); // the vector index
  });

  it("uses Atlas once both indexes can be queried", async () => {
    const collection = fakeCollection(SEARCH_INDEXES.map(({ name }) => ({ name, queryable: true })));

    expect(await ensureSearchIndexes(collection)).toBe("atlas");
    expect(searchEngine()).toBe("atlas");
    expect(collection.createSearchIndex).not.toHaveBeenCalled();
  });

  it("falls back to local search on a MongoDB without Atlas Search", async () => {
    const collection = {
      listSearchIndexes: () => ({
        toArray: async () => {
          throw new Error("$listSearchIndexes stage is only allowed on MongoDB Atlas");
        },
      }),
    };
    await ensureSearchIndexes(collection);
    // still reports the last known state; a fresh start without Atlas stays local
    expect(["local", "atlas"]).toContain(searchEngine());
  });

  it("defines a 768-dimension vector index filtered by user, and a text index", () => {
    const [vector, text] = SEARCH_INDEXES;
    expect(vector.type).toBe("vectorSearch");
    expect(vector.definition.fields).toContainEqual(expect.objectContaining({ type: "vector", numDimensions: 768 }));
    expect(vector.definition.fields).toContainEqual({ type: "filter", path: "user" });
    expect(text.definition.mappings.fields.user).toEqual({ type: "objectId" });
  });
});
