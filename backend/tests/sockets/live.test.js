import http from "node:http";
import { io as connectClient } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Short leases: the recording's transcript is saved (and its lease renewed) every 250 ms
vi.hoisted(() => {
  process.env.JOB_LEASE_MS = "1000";
});

import app from "../../src/app.js";
import { attachSockets } from "../../src/sockets/index.js";
import { MAX_CHUNK_BYTES, stopAllRecordings } from "../../src/sockets/live.socket.js";
import { startNoteUpdates } from "../../src/events/noteUpdates.js";
import { Note } from "../../src/models/Note.js";
import { User } from "../../src/models/User.js";
import { Usage } from "../../src/models/Usage.js";
import { openLiveTranscription } from "../../src/services/stt/deepgram.live.js";
import { useTestDb } from "../helpers/db.js";
import { createUser } from "../helpers/factories.js";

// A real Socket.IO server and client talk to each other; only Deepgram's live stream
// is a fake, which the tests drive by calling its onResult like Deepgram would.
vi.mock("../../src/services/stt/deepgram.live.js", () => ({ openLiveTranscription: vi.fn() }));

useTestDb();

let server;
let io;
let url;
let deepgram; // the latest fake live stream
let noteUpdates;
const clients = [];

beforeAll(async () => {
  server = http.createServer(app);
  io = attachSockets(server);
  await new Promise((resolve) => server.listen(0, resolve)); // any free port
  url = `http://localhost:${server.address().port}`;
  noteUpdates = startNoteUpdates(); // "note:update" comes from the database's change stream
  await noteUpdates.ready;
});

afterAll(async () => {
  await noteUpdates.close();
  await new Promise((resolve) => io.close(resolve));
});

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

  it("is refused for a demo account that ran out", async () => {
    const demo = await createUser({ demoExpiresAt: new Date(Date.now() + 60_000) });
    await expect(connect(demo)).resolves.toBeTruthy();
    await User.updateOne({ _id: demo.user._id }, { demoExpiresAt: new Date(Date.now() - 1000) });
    await expect(connect(demo)).rejects.toThrow("Unauthorized");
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
    // Queued for the worker, and no longer held by the recording
    expect((await Note.findById(started.noteId).select("+lease")).lease).toBeUndefined();
  });

  it("marks the note failed when nothing was said", async () => {
    const client = await connect();
    const { noteId } = await emit(client, "live:start", {});
    await emit(client, "live:stop");

    const note = await Note.findById(noteId);
    expect(note.status).toBe("failed");
    expect(note.error).toMatch(/No speech/);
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

describe("note updates", () => {
  it("reach the owner's browsers whichever process saved the change, and nobody else's", async () => {
    const bob = await createUser();
    const aliceTab = await connect(alice);
    const bobTab = await connect(bob);
    const bobSaw = [];
    bobTab.on("note:update", (update) => bobSaw.push(update));
    const note = await Note.create({ user: alice.user._id, title: "Lecture", sourceType: "audio", status: "queued" });

    // Saved directly in the database, as a worker in another process would
    const received = nextEvent(aliceTab, "note:update");
    await Note.updateOne({ _id: note._id }, { $set: { status: "transcribing", progress: 35 } });

    // (the first update may be the new note itself)
    let update = await received;
    if (update.status === "queued") update = await nextEvent(aliceTab, "note:update");
    expect(update).toEqual({ _id: String(note._id), status: "transcribing", progress: 35 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(bobSaw).toEqual([]);
  });
});

describe("recordings and server restarts", () => {
  it("hold a lease that is renewed with every transcript save while recording", async () => {
    const client = await connect();
    const { noteId } = await emit(client, "live:start", {});
    const { lease: first } = await Note.findById(noteId).select("+lease");
    deepgram.onResult({ text: "Saved soon", isFinal: true, start: 0, end: 1 });

    await vi.waitFor(async () => {
      const note = await Note.findById(noteId).select("+lease");
      expect(note.transcript.text).toBe("Saved soon");
      expect(note.lease.expiresAt.getTime()).toBeGreaterThan(first.expiresAt.getTime());
    });
  });

  it("stop when the note is deleted while recording", async () => {
    const client = await connect();
    const { noteId } = await emit(client, "live:start", {});
    const stopped = nextEvent(client, "live:error");

    await Note.deleteOne({ _id: noteId });

    expect((await stopped).message).toMatch(/deleted/);
    await vi.waitFor(() => expect(deepgram.finish).toHaveBeenCalled());
    // and, once that has finished, the user can record again
    await vi.waitFor(async () => expect((await emit(client, "live:start", {})).noteId).toBeDefined());
  });

  it("don't overwrite a recording a worker already took over (this server was presumed dead)", async () => {
    const client = await connect();
    const { noteId } = await emit(client, "live:start", {});
    // This server missed renewals; a worker finished the note from what was saved
    await Note.updateOne(
      { _id: noteId },
      { $set: { status: "done", "lease.token": "worker-lease", "transcript.text": "Saved part" } },
    );
    deepgram.onResult({ text: "Late words", isFinal: true, start: 0, end: 1 });

    await emit(client, "live:stop");

    const note = await Note.findById(noteId);
    expect(note.status).toBe("done");
    expect(note.transcript.text).toBe("Saved part");
  });

  it("are stopped and saved on shutdown, with the notes still to be written", async () => {
    const client = await connect();
    const { noteId } = await emit(client, "live:start", {});
    deepgram.onResult({ text: "Before the deploy", isFinal: true, start: 0, end: 2 });
    const told = nextEvent(client, "live:error");

    await stopAllRecordings();

    expect((await told).message).toMatch(/restarting/);
    const note = await Note.findById(noteId).select("+lease");
    expect(note.status).toBe("queued"); // the worker (here or on the new server) writes the notes
    expect(note.transcript.text).toBe("Before the deploy");
    expect(note.lease).toBeUndefined();
  });
});
