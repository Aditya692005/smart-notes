import { z } from "zod";
import { generateJson } from "../llm/index.js";

const MAX_NOTES_CHARS = 40_000; // the detailed notes of even a long lecture fit

export const FlashcardsSchema = z.object({
  cards: z
    .array(
      z.object({
        front: z.string().describe("A specific question with one clear answer"),
        back: z.string().describe("The answer, one to three sentences"),
      }),
    )
    .describe("Between 5 and 20 flashcards, more for longer notes"),
});

export const FLASHCARDS_PROMPT = `You write flashcards for a student from their notes of a lecture or meeting.

- Each card tests one thing worth remembering: a definition, fact, cause, step, comparison or example.
- Front: a specific question with one clear answer. No yes/no questions. Back: the answer in one to three sentences.
- Use only what the notes say. Don't add outside facts.
- Don't repeat a card the student already has.
- Write in the language of the notes. Make between 5 and 20 cards, depending on how much the notes contain.`;

export function buildFlashcardsMessage({ note, existingFronts }) {
  const notes = note.notes ?? {};
  const parts = [`Recording title: ${note.title}`];
  if (notes.summary) parts.push(`Summary:\n${notes.summary}`);
  if (notes.keyPoints?.length) parts.push(`Key points:\n${notes.keyPoints.map((p) => `- ${p}`).join("\n")}`);
  if (notes.markdown) parts.push(`Detailed notes:\n${notes.markdown.slice(0, MAX_NOTES_CHARS)}`);
  if (existingFronts.length) {
    parts.push(`Cards the student already has (don't repeat them):\n${existingFronts.map((f) => `- ${f}`).join("\n")}`);
  }
  return parts.join("\n\n");
}

// "What is 2NF?" and "what is 2nf" are the same question
export function sameQuestionKey(front) {
  return front.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// New cards for a note: { front, back }[], at most `room` of them, none repeating a
// question the note already has (or each other)
export async function writeFlashcards({ note, existingFronts, room }) {
  const { cards } = await generateJson({
    system: FLASHCARDS_PROMPT,
    prompt: buildFlashcardsMessage({ note, existingFronts }),
    schema: FlashcardsSchema,
    maxOutputTokens: 8192,
  });

  const seen = new Set(existingFronts.map(sameQuestionKey));
  const fresh = [];
  for (const card of cards) {
    const front = card.front.trim();
    const back = card.back.trim();
    const key = sameQuestionKey(front);
    if (!front || !back || front.length > 500 || back.length > 2000 || !key || seen.has(key)) continue;
    seen.add(key);
    fresh.push({ front, back });
  }
  return fresh.slice(0, room);
}
