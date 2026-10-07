import { useState } from "react";
import { uploadFile } from "../api/upload.api.js";

function UploadForm({ onUploaded }) {
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [uploadPercent, setUploadPercent] = useState(null); // null = not uploading
  const [error, setError] = useState("");

  const uploading = uploadPercent !== null;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!file) return;
    setUploadPercent(0);
    setError("");
    try {
      const note = await uploadFile(file, title.trim(), setUploadPercent);
      onUploaded(note);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadPercent(null);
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
            {uploading ? `Uploading ${uploadPercent}%` : "Upload & transcribe"}
          </button>
        </div>
      </div>
      {uploading && (
        <div className="progress mt-3" role="progressbar" aria-label="Upload" aria-valuenow={uploadPercent} aria-valuemin="0" aria-valuemax="100">
          <div className="progress-bar" style={{ width: `${uploadPercent}%` }} />
        </div>
      )}
      {error && <div className="alert alert-danger mt-3 mb-0">{error}</div>}
    </form>
  );
}

export default UploadForm;
