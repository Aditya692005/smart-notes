import { generateStudyNotes } from "./llm/index.js";

const NOTES_START = 70; // progress when notes writing starts...
const NOTES_END = 98; // ...and the most it shows before the notes are saved

// Generate notes + mindmap for a saved note that already has a transcript, and save them.
// Returns { parts }: how many pieces the transcript was split into (1 = one AI call).
// options: { log, signal } (signal: AbortSignal that cancels the AI calls)
export async function addNotesToNote(note, { log, signal } = {}) {
  note.status = "summarizing";
  note.progress = NOTES_START;
  note.error = undefined;
  await note.save();

  // Long recordings report each finished part. Saves run one after another (a
  // document can't be saved twice at once), and the browser sees each one.
  let saving = Promise.resolve();
  const onProgress = ({ done, total }) => {
    const progress = Math.round(NOTES_START + ((NOTES_END - NOTES_START) * done) / total);
    saving = saving
      .then(() => {
        note.progress = progress;
        return note.save();
      })
      .catch(() => {}); // only a progress update; the final save below reports real problems
  };

  const { notes, parts } = await generateStudyNotes({
    title: note.title,
    transcript: note.transcript.text,
    segments: note.transcript.segments ?? [],
    onProgress,
    log,
    signal,
  });
  await saving;

  note.notes = {
    summary: notes.summary,
    markdown: notes.markdown,
    keyPoints: notes.keyPoints,
    actionItems: notes.actionItems,
    keywords: notes.keywords,
  };
  note.mindmap = notes.mindmap;
  note.status = "done";
  note.progress = 100;
  await note.save();
  return { parts };
}
