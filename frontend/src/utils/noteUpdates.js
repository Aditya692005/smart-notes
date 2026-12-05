// Live updates ("note:update") carry a new note whole, then only the fields that
// changed, e.g. { _id, progress: 79 }; a cleared field arrives as null.

// Applies one update to a list of notes (the dashboard): merges it into the note it
// belongs to, or adds a new note at the top if `belongsInList(note)` says it fits the
// current search. A partial update for a note not in the list is ignored (e.g. an older
// note that isn't loaded yet).
export function applyNoteUpdate(notes, update, belongsInList = () => true) {
  if (notes.some((note) => note._id === update._id)) {
    return notes.map((note) => (note._id === update._id ? mergeNoteUpdate(note, update) : note));
  }
  const isWholeNote = Boolean(update.createdAt && update.title && update.sourceType);
  return isWholeNote && belongsInList(update) ? [withoutNulls(update), ...notes] : notes;
}

// One note + one update -> the updated note
export function mergeNoteUpdate(note, update) {
  return withoutNulls({ ...note, ...update });
}

function withoutNulls(note) {
  return Object.fromEntries(Object.entries(note).filter(([, value]) => value !== null));
}
