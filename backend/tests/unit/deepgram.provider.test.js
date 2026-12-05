import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { transcribeWithDeepgram } from "../../src/services/stt/deepgram.provider.js";

let audioPath;
beforeAll(async () => {
  audioPath = path.join(os.tmpdir(), `deepgram-test-${process.pid}.mp3`);
  await fs.writeFile(audioPath, "fake mp3 bytes");
});
afterAll(() => fs.rm(audioPath, { force: true }));

// Replace the real network call with a fake Deepgram answer
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

const reply = (status, body) => ({ ok: status < 400, status, statusText: "", json: async () => body });

describe("transcribeWithDeepgram", () => {
  it("sends the audio and maps Deepgram's answer to our transcript shape", async () => {
    fetchMock.mockResolvedValue(
      reply(200, {
        metadata: { duration: 12.5 },
        results: {
          channels: [{ detected_language: "en", alternatives: [{ transcript: "Hi. Hello." }] }],
          utterances: [
            { start: 0, end: 1, transcript: "Hi.", speaker: 0 },
            { start: 1.5, end: 3, transcript: "Hello.", speaker: 1 },
          ],
        },
      }),
    );

    const result = await transcribeWithDeepgram(audioPath);

    expect(result).toEqual({
      text: "Hi. Hello.",
      language: "en",
      duration: 12.5,
      segments: [
        { start: 0, end: 1, text: "Hi.", speaker: "Speaker 1" },
        { start: 1.5, end: 3, text: "Hello.", speaker: "Speaker 2" },
      ],
    });

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toMatch(/^https:\/\/api\.deepgram\.com\/v1\/listen\?/);
    expect(url).toContain("diarize=true");
    expect(options.method).toBe("POST");
    expect(options.headers).toMatchObject({
      Authorization: "Token test-deepgram-key",
      "Content-Type": "audio/mpeg",
    });
    // The file is sent as a disk-backed Blob (streamed), not read into memory first
    expect(options.body).toBeInstanceOf(Blob);
    await expect(options.body.text()).resolves.toBe("fake mp3 bytes");
  });

  it("returns an empty transcript when nothing was said", async () => {
    fetchMock.mockResolvedValue(reply(200, { metadata: { duration: 3 }, results: { channels: [{}] } }));
    const result = await transcribeWithDeepgram(audioPath);
    expect(result).toMatchObject({ text: "", segments: [] });
  });

  it("turns a Deepgram error into a readable 502", async () => {
    fetchMock.mockResolvedValue(reply(401, { err_msg: "Invalid credentials." }));
    await expect(transcribeWithDeepgram(audioPath)).rejects.toMatchObject({
      statusCode: 502,
      message: "Speech-to-text failed (401): Invalid credentials.",
    });
  });

  it.each([
    [503, true],
    [429, true],
    [500, true],
    [400, false],
    [401, false],
  ])("marks a %s from Deepgram as worth retrying: %s", async (status, retryable) => {
    fetchMock.mockResolvedValue(reply(status, { err_msg: "nope" }));
    await expect(transcribeWithDeepgram(audioPath)).rejects.toMatchObject({ statusCode: 502, retryable });
  });

  it("passes the cancel signal to the request", async () => {
    fetchMock.mockResolvedValue(reply(200, { results: {} }));
    const controller = new AbortController();
    await transcribeWithDeepgram(audioPath, { signal: controller.signal });
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
  });
});
