import { io } from "socket.io-client";

// One shared live connection to the backend for the whole app.
// The server pushes "note:update" events whenever a note's status/progress changes.
export const socket = io(import.meta.env.VITE_API_URL);
