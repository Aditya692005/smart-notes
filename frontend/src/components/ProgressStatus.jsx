import { STATUS_LABELS } from "../utils/status.js";

// Animated Bootstrap progress bar with the current stage, e.g. "Transcribing speech... 35%"
function ProgressStatus({ status, progress, compact = false }) {
  const label = STATUS_LABELS[status] || status;

  return (
    <div>
      {!compact && (
        <div className="d-flex justify-content-between small mb-1">
          <span>{label}...</span>
          <span className="text-muted">{progress}%</span>
        </div>
      )}
      <div
        className="progress"
        role="progressbar"
        aria-label={label}
        aria-valuenow={progress}
        aria-valuemin="0"
        aria-valuemax="100"
        style={compact ? { height: "4px" } : undefined}
      >
        <div
          className="progress-bar progress-bar-striped progress-bar-animated"
          style={{ width: `${Math.max(progress, 5)}%` }}
        />
      </div>
    </div>
  );
}

export default ProgressStatus;
