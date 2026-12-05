export const STATUS_LABELS = {
  recording: "Recording",
  queued: "Waiting in queue",
  extracting: "Preparing audio",
  transcribing: "Transcribing speech",
  summarizing: "Writing notes and mindmap",
  done: "Done",
  failed: "Failed",
};

const PROCESSING = ["recording", "queued", "extracting", "transcribing", "summarizing"];

export function isProcessing(status) {
  return PROCESSING.includes(status);
}

// Queued again after a temporary problem (e.g. the AI service was overloaded); the
// server retries it by itself at note.runAfter
export function isWaitingToRetry(note) {
  return note?.status === "queued" && Boolean(note.error) && Boolean(note.runAfter);
}
