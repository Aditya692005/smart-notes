import { z } from "zod";

// What every AI provider must return. Used to build the JSON schema sent to the
// model, and to validate the answer before it is saved.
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

export const SYSTEM_PROMPT = `You turn transcripts of lectures, classes and meetings into clear study notes for a student.

Work only from what the transcript says. Don't add facts that aren't in it; if the speech is unclear or cut off, keep the notes to what can be understood. Transcripts come from speech recognition, so fix obvious recognition mistakes in technical terms when the meaning is clear from context.

Write the notes in the same language as the transcript. Keep them proportional to the recording: a two-minute clip gets short notes, an hour-long lecture gets thorough ones.`;

export function buildUserMessage({ title, transcript }) {
  return `Recording title: ${title}\n\n<transcript>\n${transcript}\n</transcript>`;
}
