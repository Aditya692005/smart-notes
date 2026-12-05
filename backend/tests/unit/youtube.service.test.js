import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { env } from "../../src/config/env.js";
import {
  parseJson3,
  parseYoutubeUrl,
  pickCaptionTrack,
  ytdlpError,
  YOUTUBE_BLOCKED_MESSAGE,
  cookieArgs,
} from "../../src/services/youtube.service.js";

const WATCH = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

describe("parseYoutubeUrl", () => {
  it.each([
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=10",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?si=abc",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://www.youtube.com/live/dQw4w9WgXcQ",
  ])("turns %s into the standard watch link", (url) => {
    expect(parseYoutubeUrl(url)).toBe(WATCH);
  });

  it.each([
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/@somechannel",
    "",
    undefined,
    null,
  ])("rejects %s", (url) => {
    expect(parseYoutubeUrl(url)).toBeNull();
  });
});

describe("pickCaptionTrack", () => {
  it("prefers human-made captions in the video's language", () => {
    const info = {
      language: "en",
      subtitles: { fr: [], en: [] },
      automatic_captions: { "en-orig": [] },
    };
    expect(pickCaptionTrack(info)).toEqual({ lang: "en", auto: false });
  });

  it("matches on the base language when codes differ (en-US video, en-GB captions)", () => {
    const info = { language: "en-US", subtitles: { "en-GB": [] } };
    expect(pickCaptionTrack(info)).toEqual({ lang: "en-GB", auto: false });
  });

  it("ignores human captions in another language and uses the spoken auto-captions", () => {
    const info = {
      language: "hi",
      subtitles: { en: [] },
      automatic_captions: { en: [], "hi-orig": [], hi: [] },
    };
    expect(pickCaptionTrack(info)).toEqual({ lang: "hi-orig", auto: true });
  });

  it("uses the '-orig' auto track when the video's language is unknown", () => {
    const info = { automatic_captions: { en: [], de: [], "ta-orig": [] } };
    expect(pickCaptionTrack(info)).toEqual({ lang: "ta-orig", auto: true });
  });

  it("falls back to a plain auto track in the video's language", () => {
    const info = { language: "en", automatic_captions: { fr: [], en: [] } };
    expect(pickCaptionTrack(info)).toEqual({ lang: "en", auto: true });
  });

  it("returns null when there are no usable captions", () => {
    expect(pickCaptionTrack({ language: "en" })).toBeNull();
    expect(pickCaptionTrack({ language: "en", automatic_captions: { fr: [] } })).toBeNull();
  });
});

describe("parseJson3", () => {
  const piece = (startMs, durationMs, ...texts) => ({
    tStartMs: startMs,
    dDurationMs: durationMs,
    segs: texts.map((utf8) => ({ utf8 })),
  });

  it("groups caption pieces into segments of about 15 seconds", () => {
    const data = {
      events: [
        piece(0, 2000, "Hello", " world"),
        { tStartMs: 2500 }, // window/style event without text
        piece(5000, 1000, "\n"), // only whitespace
        piece(10000, 3000, "second  ", " part"),
        piece(16000, 2000, "next segment"),
        piece(20000, undefined, "no duration"),
      ],
    };

    expect(parseJson3(data)).toEqual([
      { start: 0, end: 13, text: "Hello world second part" },
      { start: 16, end: 20, text: "next segment no duration" },
    ]);
  });

  it("handles a file without events", () => {
    expect(parseJson3({})).toEqual([]);
  });
});

describe("ytdlpError", () => {
  const failed = (stderr, extra = {}) => ({ message: "Command failed", stderr, ...extra });

  it("reports yt-dlp's reason; a video problem isn't worth retrying", () => {
    const err = ytdlpError(failed("WARNING: x\nERROR: [youtube] abc123: Private video. Sign in if you've been granted access\n"));
    expect(err.statusCode).toBe(422);
    expect(err.message).toBe("YouTube: Private video. Sign in if you've been granted access");
    expect(err.retryable).toBe(false);
  });

  it("retries connection problems and runs that took too long", () => {
    expect(ytdlpError(failed("ERROR: HTTP Error 503: Service Unavailable")).retryable).toBe(true);
    expect(ytdlpError(failed("", { killed: true })).retryable).toBe(true);
  });

  it("explains what to do when YouTube blocks the server", () => {
    const err = ytdlpError(
      failed(
        "ERROR: [youtube] abc123: Sign in to confirm you’re not a bot. This helps protect our community. " +
          "Use --cookies-from-browser or --cookies for the authentication.",
      ),
    );
    expect(err.message).toBe(YOUTUBE_BLOCKED_MESSAGE);
    expect(err.retryable).toBe(false);
  });
});

describe("YouTube cookies (YTDLP_COOKIES_FILE)", () => {
  afterEach(() => {
    env.ytdlpCookiesFile = undefined;
  });

  it("are not used unless set", async () => {
    expect(await cookieArgs()).toEqual([]);
  });

  it("are given to yt-dlp as a private copy, since yt-dlp writes back to the file", async () => {
    const source = path.join(os.tmpdir(), `test-cookies-${Date.now()}.txt`);
    await fs.writeFile(source, "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tabc\n");
    env.ytdlpCookiesFile = source;

    const args = await cookieArgs();
    expect(args[0]).toBe("--cookies");
    expect(args[1]).not.toBe(source);
    expect(await fs.readFile(args[1], "utf8")).toBe(await fs.readFile(source, "utf8"));
    expect(await cookieArgs()).toEqual(args); // copied once, then reused
  });

  it("fail with a clear message when the file is missing", async () => {
    env.ytdlpCookiesFile = path.join(os.tmpdir(), "no-such-cookies-file.txt");
    await expect(cookieArgs()).rejects.toMatchObject({
      statusCode: 500,
      retryable: false,
      message: expect.stringContaining("YTDLP_COOKIES_FILE"),
    });
  });
});
