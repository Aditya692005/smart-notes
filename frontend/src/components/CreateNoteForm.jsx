import { useState } from "react";
import { createNote } from "../api/notes.api.js";

const SOURCE_TYPES = ["audio", "video", "youtube", "live"];

function CreateNoteForm({ onCreated }) {
  const [title, setTitle] = useState("");
  const [sourceType, setSourceType] = useState("audio");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const note = await createNote({ title, sourceType });
      onCreated(note);
      setTitle("");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card card-body mb-4">
      <div className="row g-2">
        <div className="col-md-6">
          <input
            className="form-control"
            placeholder="Note title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>
        <div className="col-md-3">
          <select
            className="form-select"
            value={sourceType}
            onChange={(e) => setSourceType(e.target.value)}
          >
            {SOURCE_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>
        <div className="col-md-3 d-grid">
          <button className="btn btn-primary" disabled={saving}>
            {saving ? "Saving..." : "Add note"}
          </button>
        </div>
      </div>
      {error && <div className="alert alert-danger mt-3 mb-0">{error}</div>}
    </form>
  );
}

export default CreateNoteForm;
