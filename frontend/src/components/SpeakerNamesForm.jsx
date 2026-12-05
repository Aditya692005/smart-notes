import { useState } from "react";

// Names for the speakers speech-to-text found ("Speaker 1" -> "Prof. Rao").
// onSave({ "Speaker 1": "Prof. Rao", "Speaker 2": "" }) ("" removes a name).
function SpeakerNamesForm({ segments, speakerNames, onSave, onCancel }) {
  const labels = [...new Set(segments.map((s) => s.speaker).filter(Boolean))];
  const [names, setNames] = useState(() => Object.fromEntries(labels.map((label) => [label, speakerNames?.[label] ?? ""])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(names);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <form className="card card-body mb-3" onSubmit={handleSubmit}>
      <h3 className="h6">Who is speaking?</h3>
      {error && <div className="alert alert-danger py-2 small">{error}</div>}
      {labels.map((label) => (
        <div key={label} className="row g-2 align-items-center mb-2">
          <label className="col-4 col-sm-3 small text-muted" htmlFor={`speaker-${label}`}>
            {label}
          </label>
          <div className="col">
            <input
              id={`speaker-${label}`}
              className="form-control form-control-sm"
              value={names[label]}
              maxLength={60}
              placeholder="Name (optional)"
              onChange={(e) => setNames({ ...names, [label]: e.target.value })}
            />
          </div>
        </div>
      ))}
      <div className="d-flex gap-2">
        <button className="btn btn-primary btn-sm" disabled={saving}>
          {saving ? "Saving..." : "Save names"}
        </button>
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default SpeakerNamesForm;
