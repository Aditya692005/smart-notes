import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateWithGemini } from "../../src/services/llm/gemini.provider.js";

// Fake Gemini SDK: tests decide what each generateContent call returns
const { generateContent, GeminiError } = vi.hoisted(() => ({
  generateContent: vi.fn(),
  GeminiError: class extends Error {
    constructor(status, message = `Gemini error ${status}`) {
      super(message);
      this.status = status;
    }
  },
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
  ApiError: GeminiError,
}));

const NOTES = {
  summary: "About joins.",
  markdown: "## Joins",
  keyPoints: ["Inner joins keep matching rows"],
  actionItems: [],
  keywords: ["join"],
  mindmap: "# Joins",
};

const ok = (body = NOTES) => ({
  text: JSON.stringify(body),
  candidates: [{ finishReason: "STOP" }],
});

const input = { title: "DBMS", transcript: "Today: joins." };
const modelsTried = () => generateContent.mock.calls.map(([request]) => request.model);

beforeEach(() => {
  generateContent.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("generateWithGemini", () => {
  it("returns validated notes and asks for JSON in our schema", async () => {
    generateContent.mockResolvedValue(ok());

    await expect(generateWithGemini(input)).resolves.toEqual(NOTES);

    const [request] = generateContent.mock.calls[0];
    expect(request.contents).toContain("Today: joins.");
    expect(request.config.responseMimeType).toBe("application/json");
    expect(request.config.responseJsonSchema.required).toEqual(
      expect.arrayContaining(["summary", "markdown", "mindmap"]),
    );
  });

  it("moves to the next model when one is out of quota or overloaded", async () => {
    generateContent
      .mockRejectedValueOnce(new GeminiError(429))
      .mockRejectedValueOnce(new GeminiError(503))
      .mockResolvedValueOnce(ok());

    await expect(generateWithGemini(input)).resolves.toEqual(NOTES);
    expect(new Set(modelsTried()).size).toBe(3); // three different models, in order
  });

  it("explains when every model is out of quota", async () => {
    generateContent.mockRejectedValue(new GeminiError(429));
    await expect(generateWithGemini(input)).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringMatching(/quota/),
    });
  });

  it("explains when every model is overloaded", async () => {
    generateContent.mockRejectedValue(new GeminiError(503));
    await expect(generateWithGemini(input)).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringMatching(/overloaded/),
    });
  });

  it("doesn't try other models when the API key is rejected", async () => {
    generateContent.mockRejectedValue(new GeminiError(403, "API key not valid"));
    await expect(generateWithGemini(input)).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringMatching(/GEMINI_API_KEY/),
    });
    expect(generateContent).toHaveBeenCalledOnce();
  });

  it("rejects an answer that doesn't match the schema", async () => {
    generateContent.mockResolvedValue(ok({ summary: "only a summary" }));
    await expect(generateWithGemini(input)).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringMatching(/unexpected format/),
    });
    expect(generateContent).toHaveBeenCalledOnce();
  });

  it("rejects an answer that isn't JSON at all", async () => {
    generateContent.mockResolvedValue({ text: "Sure! Here are your notes:", candidates: [{ finishReason: "STOP" }] });
    await expect(generateWithGemini(input)).rejects.toMatchObject({ statusCode: 502 });
  });

  it("reports notes cut off by the output limit", async () => {
    generateContent.mockResolvedValue({ text: '{"summary": "...', candidates: [{ finishReason: "MAX_TOKENS" }] });
    await expect(generateWithGemini(input)).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringMatching(/too long/),
    });
  });

  it("reports a blocked prompt", async () => {
    generateContent.mockResolvedValue({ promptFeedback: { blockReason: "SAFETY" } });
    await expect(generateWithGemini(input)).rejects.toMatchObject({ statusCode: 422 });
  });
});
