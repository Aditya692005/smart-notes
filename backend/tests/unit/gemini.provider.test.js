import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateJsonWithGemini } from "../../src/services/llm/gemini.provider.js";
import { OutputTooLongError } from "../../src/services/llm/errors.js";
import { PartNotesSchema, StudyNotesSchema } from "../../src/services/llm/studyNotes.js";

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

const input = { system: "You write notes.", prompt: "Today: joins.", schema: StudyNotesSchema };
const modelsTried = () => generateContent.mock.calls.map(([request]) => request.model);

beforeEach(() => {
  generateContent.mockReset();
});

describe("generateJsonWithGemini", () => {
  it("returns validated notes and asks for JSON in our schema", async () => {
    generateContent.mockResolvedValue(ok());

    await expect(generateJsonWithGemini(input)).resolves.toEqual(NOTES);

    const [request] = generateContent.mock.calls[0];
    expect(request.contents).toBe("Today: joins.");
    expect(request.config.systemInstruction).toBe("You write notes.");
    expect(request.config.responseMimeType).toBe("application/json");
    expect(request.config.responseJsonSchema.required).toEqual(
      expect.arrayContaining(["summary", "markdown", "mindmap"]),
    );
    expect(request.config.responseJsonSchema.$schema).toBeUndefined();
  });

  it("sends whichever schema it is given, and its output limit", async () => {
    const part = { title: "Joins", summary: "s", markdown: "### Joins", keyPoints: [], actionItems: [], keywords: [] };
    generateContent.mockResolvedValue(ok(part));

    const answer = await generateJsonWithGemini({ ...input, schema: PartNotesSchema, maxOutputTokens: 8192 });

    expect(answer).toEqual(part);
    const [request] = generateContent.mock.calls[0];
    expect(request.config.responseJsonSchema.required).toContain("title");
    expect(request.config.responseJsonSchema.required).not.toContain("mindmap");
    expect(request.config.maxOutputTokens).toBe(8192);
  });

  it("moves to the next model when one is out of quota or overloaded", async () => {
    generateContent
      .mockRejectedValueOnce(new GeminiError(429))
      .mockRejectedValueOnce(new GeminiError(503))
      .mockResolvedValueOnce(ok());

    await expect(generateJsonWithGemini(input)).resolves.toEqual(NOTES);
    expect(new Set(modelsTried()).size).toBe(3); // three different models, in order
  });

  it("explains when every model is out of quota", async () => {
    generateContent.mockRejectedValue(new GeminiError(429));
    await expect(generateJsonWithGemini(input)).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringMatching(/quota/),
    });
  });

  it("explains when every model is overloaded", async () => {
    generateContent.mockRejectedValue(new GeminiError(503));
    await expect(generateJsonWithGemini(input)).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringMatching(/overloaded/),
    });
  });

  it("doesn't try other models when the API key is rejected", async () => {
    generateContent.mockRejectedValue(new GeminiError(403, "API key not valid"));
    await expect(generateJsonWithGemini(input)).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringMatching(/GEMINI_API_KEY/),
    });
    expect(generateContent).toHaveBeenCalledOnce();
  });

  it("rejects an answer that doesn't match the schema", async () => {
    generateContent.mockResolvedValue(ok({ summary: "only a summary" }));
    await expect(generateJsonWithGemini(input)).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringMatching(/unexpected format/),
    });
    expect(generateContent).toHaveBeenCalledOnce();
  });

  it("rejects an answer that isn't JSON at all", async () => {
    generateContent.mockResolvedValue({ text: "Sure! Here are your notes:", candidates: [{ finishReason: "STOP" }] });
    await expect(generateJsonWithGemini(input)).rejects.toMatchObject({ statusCode: 502 });
  });

  it("reports notes cut off by the output limit (so they can be written in parts)", async () => {
    generateContent.mockResolvedValue({ text: '{"summary": "...', candidates: [{ finishReason: "MAX_TOKENS" }] });
    const error = await generateJsonWithGemini(input).catch((err) => err);
    expect(error).toBeInstanceOf(OutputTooLongError);
    expect(error).toMatchObject({ statusCode: 502, message: expect.stringMatching(/too long/) });
    expect(generateContent).toHaveBeenCalledOnce(); // another model wouldn't help
  });

  it("reports a blocked prompt", async () => {
    generateContent.mockResolvedValue({ promptFeedback: { blockReason: "SAFETY" } });
    await expect(generateJsonWithGemini(input)).rejects.toMatchObject({ statusCode: 422 });
  });

  it("marks a badly formatted answer as worth retrying (models are random)", async () => {
    generateContent.mockResolvedValue(ok({ summary: "only a summary" }));
    await expect(generateJsonWithGemini(input)).rejects.toMatchObject({ retryable: true });
  });

  it("stops at once when cancelled, without trying other models", async () => {
    const controller = new AbortController();
    generateContent.mockImplementation(async ({ config }) => {
      expect(config.abortSignal).toBe(controller.signal);
      controller.abort();
      throw new GeminiError(503); // what an aborted request looks like to the fallback loop
    });

    await expect(generateJsonWithGemini({ ...input, signal: controller.signal })).rejects.toBeDefined();
    expect(generateContent).toHaveBeenCalledOnce();
  });
});
