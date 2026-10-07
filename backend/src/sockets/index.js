import { Server } from "socket.io";
import { env } from "../config/env.js";
import { noteEvents } from "../events/noteEvents.js";
import { registerLiveHandlers } from "./live.socket.js";

// Live updates: every note change is pushed to connected browsers as "note:update".
// (Phase 7 adds login; then updates will go only to the note's owner.)
export function attachSockets(httpServer) {
  const io = new Server(httpServer, { cors: { origin: env.clientUrl } });
  noteEvents.on("update", (note) => io.emit("note:update", note));
  io.on("connection", (socket) => registerLiveHandlers(socket));
  return io;
}
