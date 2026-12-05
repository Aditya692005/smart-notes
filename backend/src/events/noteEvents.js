import { EventEmitter } from "node:events";

// In-process announcements of note changes: "update" with { userId, note }.
// Fed by the database change stream (noteUpdates.js); the socket layer listens and
// forwards each one to the note owner's browsers.
export const noteEvents = new EventEmitter();
