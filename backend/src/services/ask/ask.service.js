import mongoose from "mongoose";
import { Note } from "../../models/Note.js";
import { embedTexts } from "../embeddings/index.js";
import { generateJson } from "../llm/index.js";
import { hybridSearch, searchByWords } from "../search/search.service.js";
import { formatTimestamp } from "../../utils/formatTimestamp.js";
import { AnswerSchema, ASK_PROMPT, buildAskMessage } from "./askPrompt.js";

const MAX_SOURCES = 8; // pieces given to the AI: enough context, small enough to stay focused

export const NOTHING_FOUND = "Nothing in your recordings matches this question yet.";

// "Ask your notes" (retrieval-augmented generation):
// 1. embed the question
// 2. hybrid search over the user's note pieces (by meaning + by words)
// 3. the AI answers from those pieces only, citing them by number
// Returns { answer, answerable, sources: [{ number, noteId, noteTitle, kind, text, start,
// end, timeRange, url, cited }] }. noteId (optional) limits it to one note.
export async function askNotes({ userId, question, noteId }) {
  const [vector] = await embedTexts([question], { taskType: "RETRIEVAL_QUERY" });
  const hits = await hybridSearch({ userId, noteId, query: question, vector, limit: MAX_SOURCES });
  const sources = await describeSources(userId, hits);
  if (!sources.length) return { answer: NOTHING_FOUND, answerable: false, sources: [] };

  const result = await generateJson({
    system: ASK_PROMPT,
    prompt: buildAskMessage({ question, sources }),
    schema: AnswerSchema,
    maxOutputTokens: 4096,
  });

  // Keep only citations of sources that exist; the AI could invent a [9]
  const numbers = new Set(sources.map((source) => source.number));
  const answer = result.answer.replace(/\[(\d+)\]/g, (marker, n) => (numbers.has(Number(n)) ? marker : "")).trim();
  const cited = new Set(
    [...result.citations, ...[...answer.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]))].filter((n) =>
      numbers.has(n),
    ),
  );

  return {
    answer,
    answerable: result.answerable,
    sources: sources.map((source) => ({ ...source, cited: result.answerable && cited.has(source.number) })),
  };
}

// Full-text search across the user's transcripts and summaries (no AI involved):
// the passages that contain the words, best first, with where they are.
export async function searchPassages({ userId, query, noteId, limit = 20 }) {
  const hits = await searchByWords({ userId, noteId, query, limit });
  return describeSources(userId, hits);
}

// Search hits -> numbered sources with their note's title and a link to the moment
async function describeSources(userId, hits) {
  if (!hits.length) return [];
  const ids = [...new Set(hits.map((hit) => String(hit.note)))].map((id) => new mongoose.Types.ObjectId(id));
  const notes = await Note.find({ _id: { $in: ids }, user: userId }).select("title sourceType sourceUrl").lean();
  const byId = new Map(notes.map((note) => [String(note._id), note]));

  return hits
    .filter((hit) => byId.has(String(hit.note))) // e.g. a note deleted a moment ago
    .map((hit, i) => {
      const note = byId.get(String(hit.note));
      const timed = Number.isFinite(hit.start) && Number.isFinite(hit.end);
      return {
        number: i + 1,
        noteId: String(note._id),
        noteTitle: note.title,
        kind: hit.kind,
        text: hit.text,
        start: timed ? hit.start : undefined,
        end: timed ? hit.end : undefined,
        timeRange: timed ? `${formatTimestamp(hit.start)} - ${formatTimestamp(hit.end)}` : undefined,
        // A YouTube source opens the video at that moment
        url: note.sourceType === "youtube" && timed ? `${note.sourceUrl}&t=${Math.floor(hit.start)}s` : undefined,
      };
    });
}
