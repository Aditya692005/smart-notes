import { Server } from "socket.io";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { noteEvents } from "../events/noteEvents.js";
import { verifyToken } from "../utils/token.js";
import { registerLiveHandlers } from "./live.socket.js";

const userRoom = (userId) => `user:${userId}`;

// Live connection: note updates ("note:update") and live recording.
// Only logged-in users can connect, and each only receives their own notes' updates.
export function attachSockets(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: env.clientUrl },
    // Largest message a client may send (default 1 MB). Audio chunks are a few KB;
    // anything bigger than this closes the connection.
    maxHttpBufferSize: 256 * 1024,
  });

  // Runs once per connection, before anything else: check the login token
  io.use(async (socket, next) => {
    try {
      const userId = verifyToken(socket.handshake.auth?.token);
      if (!(await User.exists({ _id: userId }))) throw new Error("No such user");
      socket.data.userId = userId;
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    socket.join(userRoom(socket.data.userId)); // all of this user's tabs/devices
    registerLiveHandlers(socket);
  });

  noteEvents.on("update", ({ userId, note }) => io.to(userRoom(userId)).emit("note:update", note));
  return io;
}
