import { z } from "zod";

// What the AI returns. Each schema is turned into the JSON schema sent to the model,
// and used again to validate the answer before it is saved.

// Notes for a whole recording (the final result, and the answer of a one-call run)
export const StudyNotesSchema = z.object({
  summary: z.string().describe("2-4 sentence overview of the whole recording"),
  markdown: z
    .string()
    .describe("Full study notes in Markdown, organised with ## headings and bullet points"),
  keyPoints: z.array(z.string()).describe("The most important takeaways, one sentence each"),
  actionItems: z
    .array(z.string())
    .describe("Tasks, homework, deadlines or follow-ups actually mentioned; empty if none"),
  keywords: z.array(z.string()).describe("Important terms and concepts, a few words each"),
  mindmap: z
    .string()
    .describe(
      "Mindmap as a Markdown outline: one '# ' line for the central topic, '## ' lines for " +
        "main branches, '- ' bullets (nested with two spaces) for details. Short phrases only.",
    ),
});

// Long recordings, step 1 ("map"): notes for one part of the transcript
export const PartNotesSchema = z.object({
  title: z.string().describe("Short heading for this part, a few words"),
  summary: z.string().describe("1-2 sentences on what this part covers"),
  markdown: z
    .string()
    .describe("Study notes for this part in Markdown: ### headings (never # or ##) and bullet points"),
  keyPoints: z.array(z.string()).describe("The most important takeaways of this part, one sentence each"),
  actionItems: z
    .array(z.string())
    .describe("Tasks, homework, deadlines or follow-ups mentioned in this part; empty if none"),
  keywords: z.array(z.string()).describe("Important terms and concepts in this part, a few words each"),
});

// Long recordings, step 2 ("reduce"): everything except the detailed notes, which are
// the parts' notes put together in order
export const CombinedNotesSchema = StudyNotesSchema.omit({ markdown: true });

const BASE_PROMPT = `You turn transcripts of lectures, classes and meetings into clear study notes for a student.

Work only from what the transcript says. Don't add facts that aren't in it; if the speech is unclear or cut off, keep the notes to what can be understood. Transcripts come from speech recognition, so fix obvious recognition mistakes in technical terms when the meaning is clear from context.

Write the notes in the same language as the transcript.`;

export const SINGLE_PASS_PROMPT = `${BASE_PROMPT} Keep them proportional to the recording: a two-minute clip gets short notes, an hour-long lecture gets thorough ones.`;

export const PART_PROMPT = `${BASE_PROMPT}

The recording is long, so it was split into parts and you are given one of them. Other parts are handled separately: write thorough notes for this part only, and don't guess what came before or after. The part may begin or end in the middle of a sentence.`;

export const COMBINE_PROMPT = `You are given the notes written for each consecutive part of one long lecture or meeting, in order. Combine them into an overview of the whole recording for a student.

Work only from the notes given. Merge points that repeat across parts; keep every distinct action item (tasks, homework, deadlines). Build the mindmap around the main themes of the whole recording, not one branch per part. Write in the same language as the notes.`;

export function buildSinglePassMessage({ title, transcript }) {
  return `Recording title: ${title}\n\n<transcript>\n${transcript}\n</transcript>`;
}

export function buildPartMessage({ title, part, index, total }) {
  const range = part.timeRange ? `, ${part.timeRange} into the recording` : "";
  return `Recording title: ${title}\nThis is part ${index + 1} of ${total}${range}.\n\n<transcript_part>\n${part.text}\n</transcript_part>`;
}

export function buildCombineMessage({ title, parts }) {
  const sections = parts.map(({ notes, timeRange }, i) =>
    [
      `<part number="${i + 1}"${timeRange ? ` time="${timeRange}"` : ""}>`,
      `Title: ${notes.title}`,
      `Summary: ${notes.summary}`,
      list("Key points", notes.keyPoints),
      list("Action items", notes.actionItems),
      list("Keywords", notes.keywords),
      "</part>",
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return `Recording title: ${title}\nNumber of parts: ${parts.length}\n\n${sections.join("\n\n")}`;
}

function list(label, items) {
  return items.length ? `${label}:\n${items.map((item) => `- ${item}`).join("\n")}` : "";
}
