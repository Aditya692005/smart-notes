import { beforeEach, describe, expect, it, vi } from "vitest";
import { embedTexts, normalize } from "../../src/services/embeddings/index.js";

// Fake Gemini SDK
const { embedContent, GeminiError } = vi.hoisted(() => ({
  embedContent: vi.fn(),
  GeminiError: class extends Error {
    constructor(status) {
      super(`Gemini error ${status}`);
      this.status = status;
    }
  },
}));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { embedContent };
  },
  ApiError: GeminiError,
}));

// Answers each text with a 768-long vector of 2s (length = 2 * sqrt(768), not 1)
const answer = ({ contents }) => ({ embeddings: contents.map(() => ({ values: new Array(768).fill(2) })) });

beforeEach(() => {
  embedContent.mockReset();
  embedContent.mockImplementation(async (request) => answer(request));
});

describe("embedTexts", () => {
  it("embeds in batches of 100 and returns unit-length vectors in order", async () => {
    const texts = Array.from({ length: 250 }, (_, i) => `text ${i}`);

    const vectors = await embedTexts(texts, { taskType: "RETRIEVAL_DOCUMENT" });

    expect(vectors).toHaveLength(250);
    expect(embedContent.mock.calls.map(([request]) => request.contents.length)).toEqual([100, 100, 50]);
    expect(embedContent.mock.calls[2][0].contents[0]).toBe("text 200");
    expect(Math.hypot(...vectors[0])).toBeCloseTo(1, 10);
    const [request] = embedContent.mock.calls[0];
    expect(request.model).toBe("test-embedding-model");
    expect(request.config).toMatchObject({ taskType: "RETRIEVAL_DOCUMENT", outputDimensionality: 768 });
  });

  it("makes no request for nothing", async () => {
    expect(await embedTexts([])).toEqual([]);
    expect(embedContent).not.toHaveBeenCalled();
  });

  it("marks quota and overload errors as worth retrying, others not", async () => {
    embedContent.mockRejectedValueOnce(new GeminiError(429));
    await expect(embedTexts(["a"])).rejects.toMatchObject({ statusCode: 503, retryable: true });
    embedContent.mockRejectedValueOnce(new GeminiError(400));
    await expect(embedTexts(["a"])).rejects.toMatchObject({ statusCode: 502, retryable: false });
  });

  it("rejects an answer with the wrong number or size of vectors", async () => {
    embedContent.mockResolvedValueOnce({ embeddings: [{ values: [1, 2, 3] }] });
    await expect(embedTexts(["a"])).rejects.toMatchObject({ statusCode: 502, retryable: true });
  });
});

describe("normalize", () => {
  it("scales a vector to length 1 and leaves an all-zero vector alone", () => {
    expect(normalize([3, 4])).toEqual([0.6, 0.8]);
    expect(normalize([0, 0])).toEqual([0, 0]);
  });
});
