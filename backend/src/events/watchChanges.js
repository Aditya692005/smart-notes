import { logger } from "../utils/logger.js";

const REOPEN_DELAY_MS = 1000;
// The stream can't resume from where it was (the history it needs is gone): start fresh
const HISTORY_LOST_CODES = new Set([280, 286]);

// Follows changes to a model's collection with a MongoDB change stream (needs a replica
// set, which MongoDB Atlas always is). Every process sees every change, whoever made it,
// which is what lets the API and the worker run as separate processes.
//
// - `pipeline` filters and trims the events on the database server
// - `onChange` runs for one event at a time, in order (it may be async)
// - if the stream fails it is reopened, resuming after the last event seen, so no
//   change is skipped or delivered twice
//
// Returns { ready, close }. `ready` resolves once changes are being followed: anything
// written after that is delivered.
export function watchChanges(model, pipeline, onChange, { name }) {
  let stream;
  let resumeToken;
  let closed = false;
  let reopenTimer;
  let handling = Promise.resolve(); // runs the handlers one after another

  async function open() {
    if (closed) return;
    const options = {};
    if (resumeToken) {
      options.startAfter = resumeToken;
    } else {
      // Start from "now" by the database's clock, so changes made while the stream's
      // cursor is still being set up are included too
      const { operationTime } = await model.db.db.command({ ping: 1 });
      if (operationTime) options.startAtOperationTime = operationTime;
    }
    if (closed) return;

    stream = model.collection.watch(pipeline, options);
    stream.on("change", (change) => {
      resumeToken = change._id;
      handling = handling
        .then(() => onChange(change))
        .catch((err) => logger.error({ err, stream: name }, "Change handler failed"));
    });
    // The driver already retries brief network errors itself; this is for the rest
    stream.on("error", (err) => {
      if (closed) return;
      logger.warn({ err: err.message, code: err.code, stream: name }, "Change stream failed, reopening");
      if (HISTORY_LOST_CODES.has(err.code)) resumeToken = undefined;
      stream.close().catch(() => {});
      reopenTimer = setTimeout(() => open().catch(onOpenError), REOPEN_DELAY_MS);
    });
  }

  function onOpenError(err) {
    if (closed) return;
    logger.warn({ err: err.message, stream: name }, "Could not open change stream, retrying");
    reopenTimer = setTimeout(() => open().catch(onOpenError), REOPEN_DELAY_MS * 5);
  }

  const ready = open();
  ready.catch(onOpenError);

  return {
    ready,
    async close() {
      closed = true;
      clearTimeout(reopenTimer);
      await stream?.close().catch(() => {});
      await handling;
    },
  };
}
