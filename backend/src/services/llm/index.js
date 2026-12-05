import { env } from "../../config/env.js";
import { logger } from "../../utils/logger.js";
import { mapWithConcurrency } from "../../utils/concurrency.js";
import { generateJsonWithGemini } from "./gemini.provider.js";
import { splitTranscript } from "./chunking.js";
import { OutputTooLongError } from "./errors.js";
import {
  StudyNotesSchema,
  PartNotesSchema,
  CombinedNotesSchema,
  SINGLE_PASS_PROMPT,
  PART_PROMPT,
  COMBINE_PROMPT,
  buildSinglePassMessage,
  buildPartMessage,
  buildCombineMessage,
} from "./studyNotes.js";

// Each provider does one thing: return JSON matching a Zod schema.
// The steps below (one call, or map-reduce for long recordings) work with any of them.
const providers = {
  gemini: generateJsonWithGemini,
};

// JSON matching a Zod schema from the configured provider (also used by "Ask your notes").
// request: { system, prompt, schema, maxOutputTokens?, signal? }
export function generateJson(request) {
  const provider = providers[env.llmProvider];
  if (!provider) {
    throw new Error(`Unknown LLM_PROVIDER: ${env.llmProvider}`);
  }
  return provider(request);
}

// Sizes in characters of transcript (speech is roughly 900 characters a minute)
export const DEFAULT_LIMITS = {
  singlePassMaxChars: 60_000, // up to about an hour: notes in one AI call
  partMaxChars: 25_000, // longer: parts of about 25 minutes...
  maxParts: 12, // ...but never more than 12 AI calls for the parts (quota)
  parallelParts: 2, // parts written at the same time (free-tier rate limits)
  minSplitChars: 4_000, // shorter than this is never split
};

// Notes + mindmap for a transcript.
// Short transcripts: one AI call. Long ones (map-reduce): notes for each part
// ("map"), then one call that combines the parts' summaries into the overview, key
// points and mindmap ("reduce"); the detailed notes are the parts' notes in order,
// under headings with their time in the recording.
//
// input: { title, transcript, segments?, onProgress?({ done, total }), log?, signal? }
// (signal: an AbortSignal; once aborted, no new AI calls start and running ones are cancelled)
// returns: { notes: { summary, markdown, keyPoints, actionItems, keywords, mindmap }, parts }
export async function generateStudyNotes(input, limits = DEFAULT_LIMITS) {
  const { title, transcript, log = logger } = input;

  if (transcript.length > limits.singlePassMaxChars) {
    const maxChars = Math.max(limits.partMaxChars, Math.ceil((transcript.length / limits.maxParts) * 1.1));
    return generateInParts(generateJson, input, maxChars, limits);
  }

  try {
    const notes = await generateJson({
      system: SINGLE_PASS_PROMPT,
      prompt: buildSinglePassMessage({ title, transcript }),
      schema: StudyNotesSchema,
      signal: input.signal,
    });
    return { notes, parts: 1 };
  } catch (err) {
    if (!(err instanceof OutputTooLongError) || transcript.length < limits.minSplitChars) throw err;
    input.signal?.throwIfAborted();
    // The notes didn't fit in one answer: write them in (at least two) parts instead
    log.info({ chars: transcript.length }, "Notes too long for one AI answer, writing them in parts");
    const maxChars = Math.min(limits.partMaxChars, Math.ceil(transcript.length / 2));
    return generateInParts(generateJson, input, maxChars, limits);
  }
}

async function generateInParts(generateJson, input, maxChars, limits) {
  const { title, transcript, segments = [], onProgress = () => {}, signal } = input;
  const parts = splitTranscript({ text: transcript, segments }, { maxChars });
  const steps = parts.length + 1; // every part, then combining them
  let done = 0;
  onProgress({ done, total: steps });

  // Map: notes for each part, a few at a time
  const partNotes = await mapWithConcurrency(parts, limits.parallelParts, async (part, index) => {
    signal?.throwIfAborted();
    const notes = await generateJson({
      system: PART_PROMPT,
      prompt: buildPartMessage({ title, part, index, total: parts.length }),
      schema: PartNotesSchema,
      signal,
    });
    onProgress({ done: ++done, total: steps });
    return { notes, timeRange: part.timeRange };
  });

  // Reduce: one overview from the parts' summaries (small input, small answer)
  signal?.throwIfAborted();
  const combined = await generateJson({
    system: COMBINE_PROMPT,
    prompt: buildCombineMessage({ title, parts: partNotes }),
    schema: CombinedNotesSchema,
    signal,
  });

  return {
    notes: { ...combined, markdown: joinPartNotes(partNotes) },
    parts: parts.length,
  };
}

// "## <part title> (12:05 - 36:40)" followed by that part's notes
function joinPartNotes(partNotes) {
  return partNotes
    .map(({ notes, timeRange }) => {
      const heading = `## ${notes.title.trim()}${timeRange ? ` (${timeRange})` : ""}`;
      return `${heading}\n\n${demoteHeadings(notes.markdown.trim(), 3)}`;
    })
    .join("\n\n");
}

// Shifts a part's headings down so its top level is ### (the parts themselves use ##),
// keeping their relative levels. Lines inside ``` code blocks are left alone.
export function demoteHeadings(markdown, topLevel) {
  const lines = markdown.split("\n");
  let inCode = false;
  const headingLevels = [];
  const isHeading = lines.map((line) => {
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    const match = !inCode && /^(#{1,6})\s/.exec(line);
    if (match) headingLevels.push(match[1].length);
    return Boolean(match);
  });
  const shift = headingLevels.length ? Math.max(0, topLevel - Math.min(...headingLevels)) : 0;
  if (!shift) return markdown;

  return lines
    .map((line, i) => {
      if (!isHeading[i]) return line;
      const level = /^#+/.exec(line)[0].length;
      return "#".repeat(Math.min(6, level + shift)) + line.slice(level);
    })
    .join("\n");
}
