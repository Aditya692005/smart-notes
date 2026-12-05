import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getSharedNote } from "../api/notes.api.js";
import NotesView from "../components/NotesView.jsx";
import TranscriptView from "../components/TranscriptView.jsx";
import YouTubePlayer from "../components/YouTubePlayer.jsx";
import { formatTime } from "../utils/formatTime.js";
import { youtubeVideoId } from "../utils/timestamps.js";

const MindmapView = lazy(() => import("../components/MindmapView.jsx"));

const TABS = [
  { id: "notes", label: "Notes" },
  { id: "mindmap", label: "Mindmap" },
  { id: "transcript", label: "Transcript" },
];

// A note someone shared: read-only, no login needed
function SharedNotePage() {
  const { token } = useParams();
  const [note, setNote] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("notes");
  const playerRef = useRef(null);
  const [playingTime, setPlayingTime] = useState(null);
  const [focus, setFocus] = useState(null);

  useEffect(() => {
    let current = true;
    getSharedNote(token)
      .then((data) => current && setNote(data))
      .catch((err) => current && setError(err.message));
    return () => {
      current = false;
    };
  }, [token]);

  if (error) return <div className="alert alert-warning">{error}</div>;
  if (!note) return <div className="spinner-border" role="status" />;

  const videoId = note.sourceType === "youtube" ? youtubeVideoId(note.sourceUrl) : null;

  function seek(seconds) {
    setFocus({ time: seconds, key: Date.now() });
    if (playerRef.current && videoId) playerRef.current.seekTo(seconds);
    else setTab("transcript");
  }

  return (
    <div>
      <span className="badge text-bg-light border mb-2">Shared note (read-only)</span>
      <h2 className="h3">{note.title}</h2>
      <p className="text-muted small">
        {note.sourceType}
        {note.duration > 0 && <> &middot; {formatTime(note.duration)}</>} &middot;{" "}
        {new Date(note.createdAt).toLocaleDateString()}
        {note.expiresAt && <> &middot; link works until {new Date(note.expiresAt).toLocaleDateString()}</>}
      </p>

      {videoId && (
        <div className="mb-3" style={{ maxWidth: 640 }}>
          <YouTubePlayer ref={playerRef} videoId={videoId} onTime={setPlayingTime} />
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <ul className="nav nav-tabs card-header-tabs">
            {TABS.map((t) => (
              <li key={t.id} className="nav-item">
                <button className={`nav-link ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
                  {t.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="card-body">
          {tab === "notes" &&
            (note.notes ? <NotesView notes={note.notes} onSeek={seek} /> : <p className="text-muted mb-0">No notes.</p>)}
          {tab === "mindmap" &&
            (note.mindmap ? (
              <Suspense fallback={<div className="spinner-border spinner-border-sm" />}>
                <MindmapView markdown={note.mindmap} title={note.title} />
              </Suspense>
            ) : (
              <p className="text-muted mb-0">No mindmap.</p>
            ))}
          {tab === "transcript" && (
            <TranscriptView
              transcript={note.transcript}
              speakerNames={note.speakerNames}
              onSeek={seek}
              activeTime={playingTime}
              focus={focus}
            />
          )}
        </div>
      </div>

      <p className="small text-muted mt-3">
        Made with SmartNotes: recordings into notes, mindmaps and flashcards. <Link to="/register">Try it</Link>
      </p>
    </div>
  );
}

export default SharedNotePage;
