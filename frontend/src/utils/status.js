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
