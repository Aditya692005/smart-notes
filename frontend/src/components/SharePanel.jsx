import { useState } from "react";
import { shareNote, stopSharing } from "../api/notes.api.js";

const EXPIRY_OPTIONS = [
  { value: "", label: "Until I stop sharing" },
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
];

function shareUrl(token) {
  return `${window.location.origin}/shared/${token}`;
}

// Read-only link to the note for anyone who has it. share: the note's current
// { token, expiresAt } or undefined; onChange(newShare | undefined).
function SharePanel({ noteId, share, onChange }) {
  const [expiry, setExpiry] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    setBusy(true);
    setError("");
    try {
      onChange(await shareNote(noteId, expiry ? Number(expiry) : null));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!window.confirm("Stop sharing? The link will stop working for everyone.")) return;
    setBusy(true);
    try {
      await stopSharing(noteId);
      onChange(undefined);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(shareUrl(share.token));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const expired = share?.expiresAt && new Date(share.expiresAt) <= new Date();

  return (
    <div className="card card-body mb-3">
      <h3 className="h6">Share a read-only link</h3>
      {error && <div className="alert alert-danger py-2 small">{error}</div>}
      {share && !expired ? (
        <>
          <div className="input-group input-group-sm mb-2">
            <input className="form-control" value={shareUrl(share.token)} readOnly onFocus={(e) => e.target.select()} />
            <button className="btn btn-outline-secondary" onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="small text-muted mb-2">
            Anyone with this link can read the notes, mindmap and transcript, without logging in.{" "}
            {share.expiresAt ? `It stops working on ${new Date(share.expiresAt).toLocaleString()}.` : "It works until you stop sharing."}
          </p>
          <div>
            <button className="btn btn-outline-danger btn-sm" disabled={busy} onClick={stop}>
              Stop sharing
            </button>
          </div>
        </>
      ) : (
        <div className="d-flex flex-wrap gap-2 align-items-center">
          {expired && <span className="small text-muted">The last link has expired.</span>}
          <label className="small text-muted" htmlFor="share-expiry">
            Link works:
          </label>
          <select id="share-expiry" className="form-select form-select-sm w-auto" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
            {EXPIRY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={create}>
            Create link
          </button>
        </div>
      )}
    </div>
  );
}

export default SharePanel;
