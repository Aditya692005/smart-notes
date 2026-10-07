import { EventEmitter } from "node:events";

// In-process announcements of note changes. The model publishes here on every save;
// the socket layer listens and forwards them to the note owner's browsers.
export const noteEvents = new EventEmitter();

export function publishNoteUpdate(note) {
  noteEvents.emit("update", {
    userId: String(note.user),
    note: {
      _id: note._id,
      title: note.title,
      sourceType: note.sourceType,
      status: note.status,
      progress: note.progress,
      error: note.error,
      createdAt: note.createdAt,
    },
  });
}
