import { useState } from "react";
import { submitYoutube } from "../api/upload.api.js";

function YoutubeForm({ onSubmitted }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setSending(true);
    setError("");
    try {
      const note = await submitYoutube(url.trim(), title.trim());
      onSubmitted(note);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="row g-2">
        <div className="col-md-5">
          <input
            type="url"
            className="form-control"
            placeholder="https://www.youtube.com/watch?v=..."
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={sending}
            required
          />
        </div>
        <div className="col-md-4">
          <input
            className="form-control"
            placeholder="Title (optional, defaults to video title)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={sending}
          />
        </div>
        <div className="col-md-3 d-grid">
          <button className="btn btn-primary" disabled={sending || !url.trim()}>
            {sending ? "Adding..." : "Get notes"}
          </button>
        </div>
      </div>
      <p className="small text-muted mt-2 mb-0">
        Uses the video&apos;s captions when available, otherwise transcribes the audio.
      </p>
      {error && <div className="alert alert-danger mt-3 mb-0">{error}</div>}
    </form>
  );
}

export default YoutubeForm;
