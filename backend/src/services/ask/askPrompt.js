import { z } from "zod";

export const AnswerSchema = z.object({
  answer: z
    .string()
    .describe("The answer in Markdown. Cite the sources used inline, like [2], right after what they support."),
  answerable: z.boolean().describe("true if the sources answer the question (even partly), false if they don't"),
  citations: z.array(z.number().int()).describe("Numbers of the sources the answer used"),
});

export const ASK_PROMPT = `You answer a student's question from their own lecture and meeting recordings. You are given numbered sources: summaries of recordings and excerpts of their transcripts.

- Use only what the sources say. Don't add outside knowledge, even if you know the topic well.
- Cite every source you use, inline, like [1] or [2][4], right after the sentence it supports.
- If the sources don't answer the question, set answerable to false and say in one sentence that their recordings don't seem to cover it.
- Transcripts come from speech recognition: read past small recognition errors.
- Answer in the language of the question. Be concise: a few sentences or a short list.`;

export function buildAskMessage({ question, sources }) {
  const blocks = sources.map((source) => {
    const time = source.timeRange ? ` time="${source.timeRange}"` : "";
    const kind = source.kind === "summary" ? "summary of the recording" : "transcript excerpt";
    return `<source number="${source.number}" recording="${escapeAttribute(source.noteTitle)}" type="${kind}"${time}>\n${source.text}\n</source>`;
  });
  return `${blocks.join("\n\n")}\n\nQuestion: ${question}`;
}

function escapeAttribute(text) {
  return String(text).replace(/"/g, "'");
}
