import { describe, expect, it } from "vitest";
import { parseJson3, parseYoutubeUrl, pickCaptionTrack } from "../../src/services/youtube.service.js";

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
