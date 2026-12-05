import { useEffect } from "react";
import { formatTime } from "../utils/formatTime.js";
import { segmentIndexAt, speakerName } from "../utils/timestamps.js";

// The timed transcript.
// - onSeek(seconds): if given, each time is a button that jumps there
// - activeTime: the moment being played; its line is highlighted
// - focus: { time, key } scrolls to the line at that time (key: a new value each time,
//   so jumping to the same moment twice still scrolls)
// - speakerNames: { "Speaker 1": "Prof. Rao" }
function TranscriptView({ transcript, speakerNames, onSeek, activeTime, focus }) {
  const segments = transcript?.segments || [];
  const text = transcript?.text || "";
  const active = segmentIndexAt(segments, activeTime ?? focus?.time);
  const focusIndex = segmentIndexAt(segments, focus?.time);

  useEffect(() => {
    if (focusIndex < 0) return;
    document.getElementById(`segment-${focusIndex}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focus?.key, focusIndex]);

  if (!text) {
    return <p className="text-muted mb-0">No speech was detected in this file.</p>;
  }

  // Older/odd results may have text but no timed segments: show plain text
  if (segments.length === 0) {
    return <p className="mb-0">{text}</p>;
  }

  // Only show speakers if more than one was found
  const showSpeakers = new Set(segments.map((s) => s.speaker).filter(Boolean)).size > 1;

  return (
    <div>
      {segments.map((segment, i) => (
        <div
          key={i}
          id={`segment-${i}`}
          className={`d-flex gap-3 mb-1 px-1 py-1 rounded ${i === active ? "bg-warning-subtle" : ""}`}
        >
          {onSeek ? (
            <button
              type="button"
              className="btn btn-link btn-sm p-0 font-monospace text-decoration-none align-self-start"
              style={{ minWidth: "3.5rem" }}
              onClick={() => onSeek(segment.start)}
              title="Jump to this moment"
            >
              {formatTime(segment.start)}
            </button>
          ) : (
            <span className="text-muted small font-monospace pt-1" style={{ minWidth: "3.5rem" }}>
              {formatTime(segment.start)}
            </span>
          )}
          <p className="mb-0">
            {showSpeakers && <strong className="me-1">{speakerName(segment.speaker, speakerNames)}:</strong>}
            {segment.text}
          </p>
        </div>
      ))}
    </div>
  );
}

export default TranscriptView;
