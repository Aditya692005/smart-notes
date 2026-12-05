import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateStudyNotes, demoteHeadings } from "../../src/services/llm/index.js";
import { generateJsonWithGemini } from "../../src/services/llm/gemini.provider.js";
import { OutputTooLongError } from "../../src/services/llm/errors.js";
import { ApiError } from "../../src/utils/ApiError.js";
import {
  CombinedNotesSchema,
  PartNotesSchema,
  StudyNotesSchema,
} from "../../src/services/llm/studyNotes.js";

// The map-reduce steps are real; only the AI call is a fake that answers by schema
vi.mock("../../src/services/llm/gemini.provider.js", () => ({ generateJsonWithGemini: vi.fn() }));

// Small sizes so tests use short transcripts; same rules as the real ones
const LIMITS = { singlePassMaxChars: 1000, partMaxChars: 400, maxParts: 12, parallelParts: 2, minSplitChars: 200 };

const SINGLE = {
  summary: "Short lecture.",
  markdown: "## Joins",
  keyPoints: ["Joins combine tables"],
  actionItems: [],
  keywords: ["join"],
  mindmap: "# Joins",
};
const COMBINED = {
  summary: "A long lecture on databases.",
  keyPoints: ["Normalise first"],
  actionItems: ["Read chapter 4"],
  keywords: ["normal form"],
  mindmap: "# Databases\n## Design",
};

// Part N answers with its own number, so the tests can check the order
function partAnswer(prompt) {
  const [, number] = /This is part (\d+) of/.exec(prompt);
  return {
    title: `Topic ${number}`,
    summary: `Summary of part ${number}.`,
    markdown: `## Point ${number}\n- detail ${number}`,
    keyPoints: [`Key point ${number}`],
    actionItems: [],
    keywords: [`term${number}`],
  };
}

function fakeAi({ partDelay = 0 } = {}) {
  generateJsonWithGemini.mockImplementation(async ({ schema, prompt }) => {
    if (schema === StudyNotesSchema) return SINGLE;
    if (schema === CombinedNotesSchema) return COMBINED;
    if (schema === PartNotesSchema) {
      if (partDelay) await new Promise((resolve) => setTimeout(resolve, partDelay));
      return partAnswer(prompt);
    }
    throw new Error("unexpected schema");
  });
}

const callsWith = (schema) => generateJsonWithGemini.mock.calls.filter(([request]) => request.schema === schema);

// 60 timed segments of 50 characters, 10 seconds each: about 3000 characters, 10 minutes
const SEGMENTS = Array.from({ length: 60 }, (_, i) => ({
  start: i * 10,
  end: (i + 1) * 10,
  text: `Segment ${String(i).padStart(2, "0")} talks about databases.`.padEnd(50, "."),
}));
const LONG = { title: "DBMS", transcript: SEGMENTS.map((s) => s.text).join(" "), segments: SEGMENTS };

beforeEach(() => {
  vi.resetAllMocks();
  fakeAi();
});

describe("generateStudyNotes", () => {
  it("writes a short transcript's notes in one call", async () => {
    const onProgress = vi.fn();
    const result = await generateStudyNotes({ title: "DBMS", transcript: "Today: joins.", onProgress }, LIMITS);

    expect(result).toEqual({ notes: SINGLE, parts: 1 });
    expect(generateJsonWithGemini).toHaveBeenCalledOnce();
    const [request] = generateJsonWithGemini.mock.calls[0];
    expect(request.schema).toBe(StudyNotesSchema);
    expect(request.prompt).toContain("Recording title: DBMS");
    expect(request.prompt).toContain("Today: joins.");
    expect(onProgress).not.toHaveBeenCalled();
  });

  it("writes a long transcript in parts, then combines them (map-reduce)", async () => {
    const onProgress = vi.fn();
    const { notes, parts } = await generateStudyNotes({ ...LONG, onProgress }, LIMITS);

    const partCalls = callsWith(PartNotesSchema);
    expect(parts).toBe(partCalls.length);
    expect(parts).toBeGreaterThanOrEqual(8); // ~3060 characters / 400 per part
    expect(callsWith(StudyNotesSchema)).toHaveLength(0);
    expect(callsWith(CombinedNotesSchema)).toHaveLength(1);

    // Each part sees only its own slice of the transcript, with its place in the recording
    const prompts = partCalls.map(([request]) => request.prompt);
    expect(prompts[0]).toContain(`This is part 1 of ${parts}, 0:00 - `);
    expect(prompts[0]).toContain("Segment 00");
    expect(prompts[0]).not.toContain("Segment 59");
    expect(prompts.at(-1)).toContain(`This is part ${parts} of ${parts}`);
    expect(prompts.at(-1)).toContain(" - 10:00");
    for (const segment of SEGMENTS) {
      expect(prompts.filter((prompt) => prompt.includes(segment.text))).toHaveLength(1);
    }

    // The combine step gets the parts' summaries, not the transcript again
    const [combine] = callsWith(CombinedNotesSchema)[0];
    expect(combine.prompt).toContain(`Number of parts: ${parts}`);
    expect(combine.prompt).toContain("Summary of part 1.");
    expect(combine.prompt).toContain(`Key point ${parts}`);
    expect(combine.prompt).not.toContain("Segment 00");

    // Overview from the combine step; detailed notes = each part's notes in order, under
    // a heading with its time, the part's own headings moved one level down
    expect(notes).toMatchObject(COMBINED);
    const headings = notes.markdown.split("\n").filter((line) => line.startsWith("## "));
    expect(headings).toHaveLength(parts);
    expect(headings[0]).toMatch(/^## Topic 1 \(0:00 - \d+:\d\d\)$/);
    expect(headings.at(-1)).toMatch(new RegExp(`^## Topic ${parts} \\(\\d+:\\d\\d - 10:00\\)$`));
    expect(notes.markdown).toContain("### Point 1\n- detail 1");
    expect(notes.markdown).not.toMatch(/^## Point/m);
    expect(StudyNotesSchema.parse(notes)).toEqual(notes); // same shape as one-call notes

    // Progress: one step per part plus the combine step, only going up
    const reported = onProgress.mock.calls.map(([step]) => step);
    expect(reported[0]).toEqual({ done: 0, total: parts + 1 });
    expect(reported.at(-1)).toEqual({ done: parts, total: parts + 1 });
    expect(reported.map((step) => step.done)).toEqual([...Array(parts + 1).keys()]);
  });

  it("writes at most two parts at the same time", async () => {
    fakeAi({ partDelay: 10 });
    let running = 0;
    let mostAtOnce = 0;
    const answer = generateJsonWithGemini.getMockImplementation();
    generateJsonWithGemini.mockImplementation(async (request) => {
      running++;
      mostAtOnce = Math.max(mostAtOnce, running);
      try {
        return await answer(request);
      } finally {
        running--;
      }
    });

    await generateStudyNotes(LONG, LIMITS);
    expect(mostAtOnce).toBe(2);
  });

  it("never uses more parts than allowed, however long the recording", async () => {
    const { parts } = await generateStudyNotes(LONG, { ...LIMITS, maxParts: 3 });
    expect(parts).toBeLessThanOrEqual(3);
    expect(callsWith(PartNotesSchema)).toHaveLength(parts);
  });

  it("fails with the AI's error when a part fails, without combining or starting more parts", async () => {
    const answer = generateJsonWithGemini.getMockImplementation();
    generateJsonWithGemini.mockImplementation(async (request) => {
      if (request.prompt.includes("This is part 2 of")) {
        throw new ApiError(503, "Free AI quota reached for now. Wait a minute and try again.");
      }
      return answer(request);
    });

    await expect(generateStudyNotes(LONG, { ...LIMITS, parallelParts: 1 })).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringMatching(/quota/),
    });
    expect(callsWith(PartNotesSchema)).toHaveLength(2); // parts 1 and 2, nothing after
    expect(callsWith(CombinedNotesSchema)).toHaveLength(0);
  });

  it("falls back to parts when one call's notes are cut off by the output limit", async () => {
    const answer = generateJsonWithGemini.getMockImplementation();
    generateJsonWithGemini.mockImplementation(async (request) => {
      if (request.schema === StudyNotesSchema) throw new OutputTooLongError();
      return answer(request);
    });
    const medium = SEGMENTS.slice(0, 15); // ~760 characters: normally one call
    const log = { info: vi.fn() };

    const { notes, parts } = await generateStudyNotes(
      { title: "DBMS", transcript: medium.map((s) => s.text).join(" "), segments: medium, log },
      LIMITS,
    );

    expect(callsWith(StudyNotesSchema)).toHaveLength(1);
    expect(parts).toBeGreaterThanOrEqual(2);
    expect(callsWith(PartNotesSchema)).toHaveLength(parts);
    expect(notes.summary).toBe(COMBINED.summary);
    expect(log.info).toHaveBeenCalledOnce();
  });

  it("doesn't split a transcript too short to split; the output-limit error stands", async () => {
    generateJsonWithGemini.mockRejectedValue(new OutputTooLongError());
    await expect(generateStudyNotes({ title: "DBMS", transcript: "Short." }, LIMITS)).rejects.toBeInstanceOf(
      OutputTooLongError,
    );
    expect(generateJsonWithGemini).toHaveBeenCalledOnce();
  });

  it("doesn't retry in parts for other errors", async () => {
    generateJsonWithGemini.mockRejectedValue(new ApiError(502, "The AI returned notes in an unexpected format"));
    const medium = SEGMENTS.slice(0, 15);
    await expect(
      generateStudyNotes({ title: "DBMS", transcript: medium.map((s) => s.text).join(" "), segments: medium }, LIMITS),
    ).rejects.toMatchObject({ message: expect.stringMatching(/unexpected format/) });
    expect(generateJsonWithGemini).toHaveBeenCalledOnce();
  });
});

describe("demoteHeadings", () => {
  it("moves headings down so the top one is at the given level, keeping their nesting", () => {
    expect(demoteHeadings("# A\ntext\n## B\n### C", 3)).toBe("### A\ntext\n#### B\n##### C");
  });

  it("leaves headings that are already deep enough, and never goes past ######", () => {
    expect(demoteHeadings("### A\n#### B", 3)).toBe("### A\n#### B");
    expect(demoteHeadings("# A\n##### B", 3)).toBe("### A\n###### B");
  });

  it("doesn't touch # lines inside code blocks", () => {
    const markdown = "## Shell\n```bash\n# a comment\n```\n## Next";
    expect(demoteHeadings(markdown, 3)).toBe("### Shell\n```bash\n# a comment\n```\n### Next");
  });
});
