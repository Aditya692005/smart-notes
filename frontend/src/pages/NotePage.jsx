import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getNote, updateNote } from "../api/notes.api.js";
import TranscriptView from "../components/TranscriptView.jsx";
import { formatTime } from "../utils/formatTime.js";

function NotePage() {
  const { id } = useParams();
  const [note, setNote] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const data = await getNote(id);
        setNote(data);
        setTitle(data.title);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [id]);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setSaveMessage("");
    try {
      const updated = await updateNote(id, { title });
      setNote(updated);
      setTitle(updated.title);
      setSaveMessage("Saved.");
    } catch (err) {
      setSaveMessage(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="text-center py-5">
        <div className="spinner-border" role="status">
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <div className="alert alert-danger">{error}</div>
        <Link to="/">Back to notes</Link>
      </div>
    );
  }

  return (
    <div>
      <Link to="/" className="d-inline-block mb-3">
        Back to notes
      </Link>

      <form onSubmit={handleSave} className="d-flex gap-2 mb-2">
        <input
          className="form-control"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
        <button className="btn btn-primary" disabled={saving || title === note.title}>
          {saving ? "Saving..." : "Rename"}
        </button>
      </form>
      {saveMessage && <p className="small text-muted">{saveMessage}</p>}

      {note.status === "failed" && (
        <div className="alert alert-danger mt-3">
          Processing failed: {note.error || "unknown error"}
        </div>
      )}

      <dl className="row mt-4">
        <dt className="col-sm-3">Source</dt>
        <dd className="col-sm-9">
          {note.sourceType}
          {note.sourceUrl && <span className="text-muted"> ({note.sourceUrl})</span>}
        </dd>
        <dt className="col-sm-3">Status</dt>
        <dd className="col-sm-9">{note.status}</dd>
        {note.duration > 0 && (
          <>
            <dt className="col-sm-3">Duration</dt>
            <dd className="col-sm-9">{formatTime(note.duration)}</dd>
          </>
        )}
        {note.transcript?.language && (
          <>
            <dt className="col-sm-3">Language</dt>
            <dd className="col-sm-9">{note.transcript.language}</dd>
          </>
        )}
        <dt className="col-sm-3">Created</dt>
        <dd className="col-sm-9">{new Date(note.createdAt).toLocaleString()}</dd>
        <dt className="col-sm-3">Last updated</dt>
        <dd className="col-sm-9">{new Date(note.updatedAt).toLocaleString()}</dd>
      </dl>

      {note.status === "done" && (
        <div className="card mb-3">
          <div className="card-header">Transcript</div>
          <div className="card-body">
            <TranscriptView transcript={note.transcript} />
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-body text-muted">
          Notes and mindmap will appear here (Phase 3).
        </div>
      </div>
    </div>
  );
}

export default NotePage;