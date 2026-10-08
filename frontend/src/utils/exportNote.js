import { formatTime } from "./formatTime.js";

// "DBMS Lecture 5: Joins?" -> "DBMS Lecture 5 Joins"
export function safeFileName(title) {
  return title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "note";
}

// Makes the browser download some text as a file
export function downloadFile(fileName, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = Object.assign(document.createElement("a"), { href: url, download: fileName });
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const list = (items) => items.map((item) => `- ${item}`).join("\n");

// The whole note (notes, mindmap outline and transcript) as one Markdown document
export function noteToMarkdown(note) {
  const notes = note.notes || {};
  const parts = [`# ${note.title}`];

  if (notes.summary) parts.push(`## Summary\n\n${notes.summary}`);
  if (notes.keyPoints?.length) parts.push(`## Key points\n\n${list(notes.keyPoints)}`);
  if (notes.actionItems?.length) {
    parts.push(`## Action items\n\n${notes.actionItems.map((item) => `- [ ] ${item}`).join("\n")}`);
  }
  if (notes.keywords?.length) parts.push(`## Keywords\n\n${notes.keywords.join(", ")}`);
  // shift the notes' own headings down one level so they nest under "Detailed notes"
  if (notes.markdown) parts.push(`## Detailed notes\n\n${notes.markdown.replace(/^(#+)/gm, "$1#")}`);
  if (note.mindmap) {
    // shift the outline's headings down two levels so they nest under this section
    parts.push(`## Mindmap outline\n\n${note.mindmap.replace(/^(#+)/gm, "$1##")}`);
  }

  const segments = note.transcript?.segments || [];
  if (segments.length) {
    parts.push(`## Transcript\n\n${segments.map((s) => `**[${formatTime(s.start)}]** ${s.text}`).join("\n\n")}`);
  } else if (note.transcript?.text) {
    parts.push(`## Transcript\n\n${note.transcript.text}`);
  }

  return parts.join("\n\n") + "\n";
}
