import { formatTime } from "../utils/formatTime.js";

function TranscriptView({ transcript }) {
  const segments = transcript?.segments || [];
  const text = transcript?.text || "";

  if (!text) {
    return <p className="text-muted mb-0">No speech was detected in this file.</p>;
  }

  // Older/odd results may have text but no timed segments: show plain text
  if (segments.length === 0) {
    return <p className="mb-0">{text}</p>;
  }

  // Only show speaker labels if more than one speaker was found
  const speakers = new Set(segments.map((s) => s.speaker).filter(Boolean));
  const showSpeakers = speakers.size > 1;

  return (
    <div>
      {segments.map((segment, i) => (
        <div key={i} className="d-flex gap-3 mb-2">
          <span className="text-muted small font-monospace pt-1" style={{ minWidth: "3.5rem" }}>
            {formatTime(segment.start)}
          </span>
          <p className="mb-0">
            {showSpeakers && <strong className="me-1">{segment.speaker}:</strong>}
            {segment.text}
          </p>
        </div>
      ))}
    </div>
  );
}

export default TranscriptView;
