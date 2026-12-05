import { Note } from "../models/Note.js";
import { noteEvents } from "./noteEvents.js";
import { watchChanges } from "./watchChanges.js";

// Note fields the browser shows while a note is processed. Only changes to these are
// sent; transcript saves, lease renewals and timings never reach the browser.
const WATCHED = ["title", "status", "progress", "error", "attempts", "runAfter"];
const NEW_NOTE_FIELDS = ["_id", "title", "sourceType", "status", "progress", "error", "createdAt"];

// The database sends only matching events, trimmed to the fields used below
const PIPELINE = [
  {
    $match: {
      $or: [
        { operationType: "insert" },
        {
          operationType: "update",
          $or: [
            ...WATCHED.map((field) => ({ [`updateDescription.updatedFields.${field}`]: { $exists: true } })),
            { "updateDescription.removedFields": { $in: WATCHED } },
          ],
        },
      ],
    },
  },
  {
    $project: {
      operationType: 1,
      documentKey: 1,
      "fullDocument.user": 1,
      ...Object.fromEntries(NEW_NOTE_FIELDS.map((field) => [`fullDocument.${field}`, 1])),
      ...Object.fromEntries(WATCHED.map((field) => [`updateDescription.updatedFields.${field}`, 1])),
      "updateDescription.removedFields": 1,
    },
  },
];

// Turns note changes in the database into "update" events on noteEvents (the socket
// layer forwards them as "note:update"). A new note is sent whole; after that only the
// fields that changed, e.g. { _id, progress: 79 }. A removed field is sent as null.
export function startNoteUpdates() {
  // Who owns each note, so updates go to the right user's browsers. An update event
  // carries only the changed fields, so the owner is remembered from the note's insert
  // (or looked up once). Owners never change, so the cache can't be wrong.
  const owners = new Map();
  const MAX_CACHED_OWNERS = 10_000;

  function rememberOwner(noteId, userId) {
    if (owners.size >= MAX_CACHED_OWNERS) owners.delete(owners.keys().next().value); // oldest
    owners.set(noteId, userId);
  }

  async function ownerOf(noteId) {
    if (!owners.has(noteId)) {
      const note = await Note.findById(noteId).select("user").lean();
      if (!note) return null; // already deleted
      rememberOwner(noteId, String(note.user));
    }
    return owners.get(noteId);
  }

  async function handleChange(change) {
    const noteId = String(change.documentKey._id);

    if (change.operationType === "insert") {
      const doc = change.fullDocument;
      rememberOwner(noteId, String(doc.user));
      const note = Object.fromEntries(NEW_NOTE_FIELDS.filter((f) => doc[f] !== undefined).map((f) => [f, doc[f]]));
      noteEvents.emit("update", { userId: String(doc.user), note });
      return;
    }

    const userId = await ownerOf(noteId);
    if (!userId) return;
    const { updatedFields = {}, removedFields = [] } = change.updateDescription;
    const note = { _id: change.documentKey._id };
    for (const field of WATCHED) {
      if (field in updatedFields) note[field] = updatedFields[field];
      if (removedFields.includes(field)) note[field] = null;
    }
    noteEvents.emit("update", { userId, note });
  }

  return watchChanges(Note, PIPELINE, handleChange, { name: "note-updates" });
}
