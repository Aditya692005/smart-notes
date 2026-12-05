import { describe, expect, it } from "vitest";
import {
  linkTimestamps,
  parseTime,
  segmentIndexAt,
  speakerName,
  timeFromLink,
  youtubeVideoId,
} from "./timestamps.js";

describe("parseTime", () => {
  it.each([
    ["0:00", 0],
    ["12:05", 725],
    ["1:02:05", 3725],
    ["5", null],
    ["1:2", null],
    ["", null],
  ])("%s -> %s", (text, seconds) => {
    expect(parseTime(text)).toBe(seconds);
  });
});

describe("linkTimestamps", () => {
  it("links the start time of part headings", () => {
    expect(linkTimestamps("## Joins (12:05 - 24:40)\n- inner")).toBe("## Joins ([12:05](#t=725) - 24:40)\n- inner");
    expect(linkTimestamps("## Wrap-up (1:02:05 - 1:10:00)")).toBe("## Wrap-up ([1:02:05](#t=3725) - 1:10:00)");
  });

  it("leaves other text alone", () => {
    const text = "- meet at (10:30 - 11:00)\n## Plain heading\n## Score (3 - 1)";
    expect(linkTimestamps(text)).toBe(text);
  });
});

describe("timeFromLink", () => {
  it("reads the links made by linkTimestamps", () => {
    expect(timeFromLink("#t=725")).toBe(725);
    expect(timeFromLink("https://example.com")).toBeNull();
    expect(timeFromLink("#t=abc")).toBeNull();
  });
});

describe("segmentIndexAt", () => {
  const segments = [{ start: 0 }, { start: 10 }, { start: 25 }];
  it.each([
    [0, 0],
    [9.7, 0],
    [9.9, 1], // the player can report a moment early after a jump to 10 s
    [10, 1],
    [24, 1],
    [500, 2],
    [null, -1],
  ])("at %s s -> segment %s", (seconds, index) => {
    expect(segmentIndexAt(segments, seconds)).toBe(index);
  });
});

describe("youtubeVideoId", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?t=5", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/watch?list=x&v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["lecture.mp3", null],
    [undefined, null],
  ])("%s -> %s", (url, id) => {
    expect(youtubeVideoId(url)).toBe(id);
  });
});

describe("speakerName", () => {
  it("uses the name the owner gave, or the label", () => {
    expect(speakerName("Speaker 1", { "Speaker 1": "Prof. Rao" })).toBe("Prof. Rao");
    expect(speakerName("Speaker 2", { "Speaker 1": "Prof. Rao" })).toBe("Speaker 2");
    expect(speakerName("Speaker 2", undefined)).toBe("Speaker 2");
  });
});
