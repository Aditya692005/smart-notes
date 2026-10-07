export const STATUS_LABELS = {
  queued: "Waiting in queue",
  extracting: "Preparing audio",
  transcribing: "Transcribing speech",
  summarizing: "Writing notes and mindmap",
  done: "Done",
  failed: "Failed",
};

const PROCESSING = ["queued", "extracting", "transcribing", "summarizing"];

export function isProcessing(status) {
  return PROCESSING.includes(status);
}
