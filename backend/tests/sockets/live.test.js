import http from "node:http";
import { io as connectClient } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { attachSockets } from "../../src/sockets/index.js";
import { MAX_CHUNK_BYTES } from "../../src/sockets/live.socket.js";
import { Note } from "../../src/models/Note.js";
import { Usage } from "../../src/models/Usage.js";
import { openLiveTranscription } from "../../src/services/stt/deepgram.live.js";
import { wakeWorker } from "../../src/jobs/worker.js";
import { useTestDb } from "../helpers/db.js";
import { createUser } from "../helpers/factories.js";

// A real Socket.IO server and client talk to each other; only Deepgram's live stream
// is a fake, which the tests drive by calling its onResult like Deepgram would.
vi.mock("../../src/services/stt/deepgram.live.js", () => ({ openLiveTranscription: vi.fn() }));
vi.mock("../../src/jobs/worker.js", () => ({ wakeWorker: vi.fn(), startWorker: vi.fn() }));

useTestDb();

let server;
let io;
let url;
let deepgram; // the latest fake live stream
const clients = [];

beforeAll(async () => {
  server = http.createServer(app);
  io = attachSockets(server);
  await new Promise((resolve) => server.listen(0, resolve)); // any free port
  url = `http://localhost:${server.address().port}`;
});

afterAll(() => new Promise((resolve) => io.close(resolve)));

let alice;
beforeEach(async () => {
  vi.clearAllMocks();
  openLiveTranscription.mockImplementation(({ onResult, onError }) => {
    deepgram = { send: vi.fn(), finish: vi.fn(async () => {}), onResult, onError };
    return deepgram;
  });
  alice = await createUser();
});

afterEach(() => {
  for (const client of clients.splice(0)) client.disconnect();
});

// Connects like the browser does, with the login token
function connect(user = alice) {
  const client = connectClient(url, {
    auth: { token: user?.auth.replace("Bearer ", "") },
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
  });
  clients.push(client);
  return new Promise((resolve, reject) => {
    client.on("connect", () => resolve(client));
    client.on("connect_error", reject);
  });
}

const emit = (client, event, ...args) => client.timeout(3000).emitWithAck(event, ...args);
const nextEvent = (client, event) => new Promise((resolve) => client.once(event, resolve));

describe("connecting", () => {
  it("is refused without a valid login token", async () => {
    await expect(connect(null)).rejects.toThrow("Unauthorized");
  });
});

describe("a live recording", () => {
  it("streams audio to speech-to-text, shows words as they come, and queues the note on stop", async () => {
    const client = await connect();

    const started = await emit(client, "live:start", { title: " DBMS live ", language: "en" });
    expect(started.noteId).toBeDefined();
    const recording = await Note.findById(started.noteId);
    expect(recording).toMatchObject({ title: "DBMS live", status: "recording", sourceType: "live" });

    // Browser -> server -> Deepgram
    client.emit("live:audio", Buffer.from("opus chunk"));
    await vi.waitFor(() => expect(deepgram.send).toHaveBeenCalledWith(Buffer.from("opus chunk")));

    // Deepgram -> server -> browser
    const shown = nextEvent(client, "live:transcript");
    deepgram.onResult({ text: "Hello class", isFinal: true, start: 0, end: 1.2 });
    expect(await shown).toEqual({ text: "Hello class", isFinal: true, start: 0, end: 1.2 });

    const stopped = await emit(client, "live:stop");
    expect(String(stopped.noteId)).toBe(String(started.noteId));
    expect(deepgram.finish).toHaveBeenCalled();

    const note = await Note.findById(started.noteId);
    expect(note.status).toBe("queued");
    expect(note.transcript.text).toBe("Hello class");
    expect(note.transcript.segments[0]).toMatchObject({ start: 0, end: 1.2, text: "Hello class" });
    expect(wakeWorker).toHaveBeenCalled();
  });

  it("marks the note failed when nothing was said", async () => {
    const client = await connect();
    const { noteId } = await emit(client, "live:start", {});
    await emit(client, "live:stop");

    const note = await Note.findById(noteId);
    expect(note.status).toBe("failed");
    expect(note.error).toMatch(/No speech/);
    expect(wakeWorker).not.toHaveBeenCalled();
  });

  it("keeps what was said when the tab closes mid-recording", async () => {
    const client = await connect();
    const { noteId } = await emit(client, "live:start", {});
    deepgram.onResult({ text: "Saved anyway", isFinal: true, start: 0, end: 1 });

    client.disconnect();

    await vi.waitFor(async () => expect((await Note.findById(noteId)).status).toBe("queued"));
    expect((await Note.findById(noteId)).transcript.text).toBe("Saved anyway");
  });

  it("ignores audio that isn't binary", async () => {
    const client = await connect();
    await emit(client, "live:start", {});
    client.emit("live:audio", "not audio");
    client.emit("live:audio", { evil: true });
    await emit(client, "live:stop");
    expect(deepgram.send).not.toHaveBeenCalled();
  });

  it("stops, keeping what was said, when a client sends an oversized chunk", async () => {
    const client = await connect();
    const { noteId } = await emit(client, "live:start", {});
    deepgram.onResult({ text: "Before the big chunk", isFinal: true, start: 0, end: 1 });

    const error = nextEvent(client, "live:error");
    client.emit("live:audio", Buffer.alloc(MAX_CHUNK_BYTES + 1));

    expect((await error).message).toMatch(/too large/);
    expect(deepgram.send).not.toHaveBeenCalled();
    await vi.waitFor(async () => expect((await Note.findById(noteId)).status).toBe("queued"));
  });
});

describe("limits", () => {
  it("allows one recording per user at a time, across tabs", async () => {
    const tab1 = await connect();
    const tab2 = await connect();

    expect((await emit(tab1, "live:start", {})).noteId).toBeDefined();
    const second = await emit(tab2, "live:start", {});
    expect(second.error).toMatch(/already recording in another tab/);

    // Another user can record at the same time
    const bob = await createUser();
    expect((await emit(await connect(bob), "live:start", {})).noteId).toBeDefined();

    // Once the first tab stops, the second may start
    await emit(tab1, "live:stop");
    expect((await emit(tab2, "live:start", {})).noteId).toBeDefined();
  });

  it("refuses to start when the daily limit is used up, without blocking later tries", async () => {
    await Usage.insertMany(Array.from({ length: 5 }, () => ({ user: alice.user._id, action: "live" })));
    const client = await connect();

    const first = await emit(client, "live:start", {});
    expect(first.error).toMatch(/Daily limit reached/);
    expect(await Note.countDocuments()).toBe(0);

    // Still refused for the quota, not wrongly for "already recording"
    const second = await emit(client, "live:start", {});
    expect(second.error).toMatch(/Daily limit reached/);
  });

  it("removes the empty note when the speech-to-text stream can't open", async () => {
    openLiveTranscription.mockImplementationOnce(() => {
      throw new Error("DEEPGRAM_API_KEY is not set");
    });
    const client = await connect();

    const res = await emit(client, "live:start", {});

    expect(res.error).toMatch(/DEEPGRAM_API_KEY/);
    expect(await Note.countDocuments()).toBe(0);
    expect((await emit(client, "live:start", {})).noteId).toBeDefined(); // not stuck
  });
});
