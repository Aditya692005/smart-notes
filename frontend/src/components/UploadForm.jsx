import { useState } from "react";
import { uploadFile } from "../api/upload.api.js";

function UploadForm({ onUploaded, onFailed }) {
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const note = await uploadFile(file, title.trim());
      onUploaded(note);
    } catch (err) {
      setError(err.message);
      onFailed();
    } finally {
      setUploading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card card-body mb-4">
      <h2 className="h5 mb-3">Upload audio or video</h2>
      <div className="row g-2">
        <div className="col-md-5">
          <input
            type="file"
            className="form-control"
            accept="audio/*,video/*"
            onChange={(e) => setFile(e.target.files[0] || null)}
            disabled={uploading}
            required
          />
        </div>
        <div className="col-md-4">
          <input
            className="form-control"
            placeholder="Title (optional, defaults to file name)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={uploading}
          />
        </div>
        <div className="col-md-3 d-grid">
          <button className="btn btn-primary" disabled={uploading || !file}>
            {uploading ? (
              <>
                <span className="spinner-border spinner-border-sm me-2" />
                Transcribing...
              </>
            ) : (
              "Upload & transcribe"
            )}
          </button>
        </div>
      </div>
      {uploading && (
        <p className="small text-muted mt-2 mb-0">
          Uploading and transcribing. Long files can take a minute or two, please keep this tab open.
        </p>
      )}
      {error && <div className="alert alert-danger mt-3 mb-0">{error}</div>}
    </form>
  );
}

export default UploadForm;
