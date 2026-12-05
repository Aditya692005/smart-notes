import crypto from "node:crypto";
import os from "node:os";
import { env } from "../config/env.js";
import { Note } from "../models/Note.js";

// Which process holds a lease (for logs and debugging): "hostname:pid"
export const INSTANCE_ID = `${os.hostname()}:${process.pid}`;

// A lease says "this process is working on this note until expiresAt". The holder
// renews it while it works. If the process crashes, nobody renews it, it expires, and
// any worker may take the job over. The token is new for every lease: writes made
// under a lease include it as a condition, so a process that lost its lease (the job
// was taken over, or the note deleted) can no longer change the note ("fencing").
export function newLease() {
  return {
    owner: INSTANCE_ID,
    token: crypto.randomUUID(),
    expiresAt: new Date(Date.now() + env.jobLeaseMs),
  };
}

export function renewEveryMs() {
  return Math.max(50, Math.floor(env.jobLeaseMs / 4)); // a few renewals per lease
}

// Pushes the expiry forward. Returns false if the lease is gone (note deleted, or
// lease taken over / released), meaning the holder must stop working on the note.
export async function renewLease(noteId, token, extraChanges = {}) {
  const result = await Note.updateOne(
    { _id: noteId, "lease.token": token },
    { $set: { "lease.expiresAt": new Date(Date.now() + env.jobLeaseMs), ...extraChanges } },
  );
  return result.matchedCount === 1;
}

// Renews the lease every few seconds until stopped; calls onLost once if it's gone.
// Database errors are only logged by the caller's onError: a short outage shouldn't
// stop a job, and if it lasts, the lease expires and the job is taken over.
export function keepLeaseAlive(noteId, token, { onLost, onError }) {
  let stopped = false;
  const timer = setInterval(async () => {
    try {
      const held = await renewLease(noteId, token);
      if (!held && !stopped) {
        stopped = true;
        clearInterval(timer);
        onLost();
      }
    } catch (err) {
      onError?.(err);
    }
  }, renewEveryMs());
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
