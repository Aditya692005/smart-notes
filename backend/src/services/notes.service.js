import { generateStudyNotes } from "./llm/index.js";

// Generate notes + mindmap for a saved note that already has a transcript, and save them
export async function addNotesToNote(note) {
  note.status = "summarizing";
  note.progress = 70;
  note.error = undefined;
  await note.save();

  const result = await generateStudyNotes({
    title: note.title,
    transcript: note.transcript.text,
  });

  note.notes = {
    summary: result.summary,
    markdown: result.markdown,
    keyPoints: result.keyPoints,
    actionItems: result.actionItems,
    keywords: result.keywords,
  };
  note.mindmap = result.mindmap;
  note.status = "done";
  note.progress = 100;
  await note.save();
  return note;
}
