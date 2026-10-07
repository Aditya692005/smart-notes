import { useState } from "react";
import UploadForm from "./UploadForm.jsx";
import YoutubeForm from "./YoutubeForm.jsx";

const SOURCES = [
  { id: "file", label: "Upload file" },
  { id: "youtube", label: "YouTube link" },
];

// The "add a recording" card: one tab per kind of input
function NewNotePanel({ onCreated }) {
  const [source, setSource] = useState("file");

  return (
    <div className="card mb-4">
      <div className="card-header">
        <ul className="nav nav-tabs card-header-tabs">
          {SOURCES.map((s) => (
            <li key={s.id} className="nav-item">
              <button
                className={`nav-link ${source === s.id ? "active" : ""}`}
                onClick={() => setSource(s.id)}
              >
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="card-body">
        {source === "file" && <UploadForm onUploaded={onCreated} />}
        {source === "youtube" && <YoutubeForm onSubmitted={onCreated} />}
      </div>
    </div>
  );
}

export default NewNotePanel;
