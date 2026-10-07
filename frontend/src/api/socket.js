import { io } from "socket.io-client";
import { getToken } from "./token.js";

// One shared live connection to the backend for the whole app.
// The server pushes "note:update" events whenever one of your notes changes.
// It connects only once you're logged in (see AuthProvider), sending the login
// token each time it (re)connects.
export const socket = io(import.meta.env.VITE_API_URL, {
  autoConnect: false,
  auth: (send) => send({ token: getToken() }),
});
