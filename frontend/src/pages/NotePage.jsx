import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { getNote, updateNote, generateNotes } from "../api/notes.api.js";
import { socket } from "../api/socket.js";
import TranscriptView from "../components/TranscriptView.jsx";
import NotesView from "../components/NotesView.jsx";
import ProgressStatus from "../components/ProgressStatus.jsx";
import EditTextForm from "../components/EditTextForm.jsx";
import PrintableNote from "../components/PrintableNote.jsx";
import AskPanel from "../components/AskPanel.jsx";
import YouTubePlayer from "../components/YouTubePlayer.jsx";
import FlashcardsPanel from "../components/FlashcardsPanel.jsx";
import SharePanel from "../components/SharePanel.jsx";
import SpeakerNamesForm from "../components/SpeakerNamesForm.jsx";
import { youtubeVideoId } from "../utils/timestamps.js";
import {
  downloadFile,
  noteToMarkdown,
  safeFileName,
} from "../utils/exportNote.js";
import { formatTime } from "../utils/formatTime.js";
import { STATUS_LABELS, isProcessing, isWaitingToRetry } from "../utils/status.js";
import { mergeNoteUpdate } from "../utils/noteUpdates.js";

// Loaded only when the Mindmap tab is opened (the drawing library is large)
const MindmapView = lazy(() => import("../components/MindmapView.jsx"));

const TRANSCRIPT_SOURCES = {
  "speech-to-text": "Speech-to-text (Deepgram)",
  captions: "YouTube captions",
  "auto-captions": "YouTube auto-generated captions",
};

const TABS = [
  { id: "notes", label: "Notes" },
  { id: "mindmap", label: "Mindmap" },
  { id: "transcript", label: "Transcript" },
  { id: "flashcards", label: "Flashcards" },
  { id: "ask", label: "Ask" },
];

// Shown on the Ask tab while the note isn't searchable yet
function searchIndexMessage(note) {
  const index = note.searchIndex;
  if (index?.status === "ready") return null;
  if (index?.status === "failed") return `This note couldn't be prepared for questions: ${index.error}`;
  if (note.status !== "done") return "Questions can be asked once the notes are ready.";
  // Old notes, edited notes and new notes are (re)indexed in the background
  return "This note is being prepared for questions; answers may miss it for a minute.";
}

// A fresh page for each note and each ?t= (a link to a moment, e.g. from Ask)
function NotePageRoute() {
  const { id } = useParams();
  const [params] = useSearchParams();
  return <NotePage key={`${id}|${params.get("t")}`} />;
}

function NotePage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const startTime = params.get("t") !== null && Number.isFinite(Number(params.get("t"))) ? Number(params.get("t")) : null;
  const [note, setNote] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");

  const [tab, setTab] = useState(startTime !== null ? "transcript" : null); // null = pick automatically
  const [generateError, setGenerateError] = useState("");
  const [editing, setEditing] = useState(null); // null | "notes" | "mindmap" | "speakers"
  const [sharing, setSharing] = useState(false);

  // Timestamps: YouTube notes have the video on the page; jumping plays it from there.
  // Any note scrolls its transcript to that moment.
  const playerRef = useRef(null);
  const [playingTime, setPlayingTime] = useState(null);
  const [focus, setFocus] = useState(startTime !== null ? { time: startTime, key: 0 } : null);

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

  // Live updates for this note while it is being processed
  useEffect(() => {
    function reloadNote() {
      getNote(id)
        .then(setNote)
        .catch(() => {});
    }
    function handleUpdate(update) {
      if (update._id !== id) return;
      if (update.status === "done" || update.status === "failed") {
        reloadNote(); // fetch the finished transcript / notes / mindmap
      } else {
        setNote((prev) => (prev ? mergeNoteUpdate(prev, update) : prev));
      }
    }

    socket.on("note:update", handleUpdate);
    socket.io.on("reconnect", reloadNote); // catch up on anything missed while offline
    return () => {
      socket.off("note:update", handleUpdate);
      socket.io.off("reconnect", reloadNote);
    };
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

  // Queues the job; progress then arrives through live updates
  async function handleGenerate() {
    setGenerateError("");
    try {
      const queued = await generateNotes(id);
      setNote(queued);
      setTab("notes");
    } catch (err) {
      setGenerateError(err.message);
    }
  }

  async function saveNotes({ summary, markdown }) {
    const updated = await updateNote(id, { notes: { summary, markdown } });
    setNote(updated);
    setEditing(null);
  }

  async function saveMindmap({ mindmap }) {
    const updated = await updateNote(id, { mindmap });
    setNote(updated);
    setEditing(null);
  }

  function downloadMarkdown() {
    downloadFile(
      `${safeFileName(note.title)}.md`,
      noteToMarkdown(note),
      "text/markdown",
    );
  }

  function openTab(tabId) {
    setTab(tabId);
    setEditing(null);
  }

  // Jump to a moment of the recording (a transcript time, a part heading, a citation)
  function seek(seconds) {
    setFocus({ time: seconds, key: Date.now() });
    if (playerRef.current && videoId) {
      playerRef.current.seekTo(seconds);
    } else {
      openTab("transcript"); // no video to play: show the words said at that moment
    }
  }

  async function saveSpeakers(names) {
    const updated = await updateNote(id, { speakers: names });
    setNote(updated);
    setEditing(null);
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

  const processing = isProcessing(note.status);
  const hasTranscript = Boolean(note.transcript?.text);
  const hasNotes = Boolean(note.notes?.markdown || note.notes?.summary);
  const activeTab = tab ?? (hasNotes ? "notes" : "transcript");
  const videoId = note.sourceType === "youtube" ? youtubeVideoId(note.sourceUrl) : null;
  const speakerCount = new Set((note.transcript?.segments ?? []).map((s) => s.speaker).filter(Boolean)).size;

  return (
    <div>
      <div className="d-print-none">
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
          <button
            className="btn btn-primary"
            disabled={saving || title === note.title}
          >
            {saving ? "Saving..." : "Rename"}
          </button>
        </form>
        {saveMessage && <p className="small text-muted">{saveMessage}</p>}

        {processing && (
          <div className="card card-body mt-3">
            <ProgressStatus status={note.status} progress={note.progress} />
            {isWaitingToRetry(note) && (
              <p className="small text-warning-emphasis mt-2 mb-0">
                A temporary problem interrupted processing ({note.error}). It will be retried
                automatically at {new Date(note.runAfter).toLocaleTimeString()}.
              </p>
            )}
            <p className="small text-muted mt-2 mb-0">
              {note.status === "recording"
                ? "This note is being recorded live. Notes are written when the recording stops."
                : "You can leave this page; processing continues in the background."}
            </p>
          </div>
        )}

        {note.status === "failed" && (
          <div className="alert alert-danger mt-3">
            Processing failed: {note.error || "unknown error"}
          </div>
        )}

        <dl className="row mt-4">
          <dt className="col-sm-3">Source</dt>
          <dd className="col-sm-9">
            {note.sourceType}
            {note.sourceType === "youtube" ? (
              <>
                {" "}
                (
                <a href={note.sourceUrl} target="_blank" rel="noreferrer">
                  watch on YouTube
                </a>
                )
              </>
            ) : (
              note.sourceUrl && (
                <span className="text-muted"> ({note.sourceUrl})</span>
              )
            )}
          </dd>
          {note.transcript?.source && (
            <>
              <dt className="col-sm-3">Transcript from</dt>
              <dd className="col-sm-9">
                {TRANSCRIPT_SOURCES[note.transcript.source] ||
                  note.transcript.source}
              </dd>
            </>
          )}
          <dt className="col-sm-3">Status</dt>
          <dd className="col-sm-9">
            {STATUS_LABELS[note.status] || note.status}
          </dd>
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
          <dd className="col-sm-9">
            {new Date(note.createdAt).toLocaleString()}
          </dd>
          <dt className="col-sm-3">Last updated</dt>
          <dd className="col-sm-9">
            {new Date(note.updatedAt).toLocaleString()}
          </dd>
        </dl>

        {hasTranscript && !processing && (
          <div className="d-flex flex-wrap gap-2 mb-3">
            <button
              className="btn btn-outline-primary btn-sm"
              onClick={handleGenerate}
            >
              {hasNotes ? "Regenerate notes" : "Generate notes"}
            </button>
            <button
              className="btn btn-outline-secondary btn-sm"
              onClick={downloadMarkdown}
            >
              Download Markdown
            </button>
            <button
              className="btn btn-outline-secondary btn-sm"
              onClick={() => window.print()}
            >
              Print / Save as PDF
            </button>
            {note.status === "done" && (
              <button
                className={`btn btn-sm ${note.share ? "btn-success" : "btn-outline-secondary"}`}
                onClick={() => setSharing(!sharing)}
              >
                {note.share ? "Shared" : "Share"}
              </button>
            )}
          </div>
        )}
        {sharing && note.status === "done" && (
          <SharePanel noteId={id} share={note.share} onChange={(share) => setNote({ ...note, share })} />
        )}

        {videoId && hasTranscript && (
          <div className="mb-3" style={{ maxWidth: 640 }}>
            <YouTubePlayer ref={playerRef} videoId={videoId} startAt={startTime} onTime={setPlayingTime} />
          </div>
        )}
        {generateError && (
          <div className="alert alert-danger">{generateError}</div>
        )}

        {hasTranscript && (
          <div className="card">
            <div className="card-header">
              <ul className="nav nav-tabs card-header-tabs">
                {TABS.map((t) => (
                  <li key={t.id} className="nav-item">
                    <button
                      className={`nav-link ${activeTab === t.id ? "active" : ""}`}
                      onClick={() => openTab(t.id)}
                    >
                      {t.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="card-body">
              {activeTab === "notes" &&
                (editing === "notes" ? (
                  <EditTextForm
                    fields={[
                      {
                        name: "summary",
                        label: "Summary",
                        value: note.notes?.summary,
                        rows: 3,
                      },
                      {
                        name: "markdown",
                        label: "Detailed notes (Markdown)",
                        value: note.notes?.markdown,
                        rows: 16,
                        help: "Use ## for headings, - for bullet points, **bold** for emphasis.",
                      },
                    ]}
                    onSave={saveNotes}
                    onCancel={() => setEditing(null)}
                  />
                ) : hasNotes ? (
                  <>
                    {!processing && (
                      <div className="text-end mb-2">
                        <button
                          className="btn btn-outline-secondary btn-sm"
                          onClick={() => setEditing("notes")}
                        >
                          Edit notes
                        </button>
                      </div>
                    )}
                    <NotesView notes={note.notes} onSeek={seek} />
                  </>
                ) : (
                  <p className="text-muted mb-0">
                    {processing
                      ? "Notes are being written..."
                      : 'No notes yet. Click "Generate notes".'}
                  </p>
                ))}
              {activeTab === "mindmap" &&
                (editing === "mindmap" ? (
                  <EditTextForm
                    fields={[
                      {
                        name: "mindmap",
                        label: "Mindmap outline",
                        value: note.mindmap,
                        rows: 16,
                        help: "# central topic, ## main branches, - details (indent with two spaces to nest).",
                      },
                    ]}
                    onSave={saveMindmap}
                    onCancel={() => setEditing(null)}
                  />
                ) : note.mindmap ? (
                  <>
                    {!processing && (
                      <div className="text-end mb-2">
                        <button
                          className="btn btn-outline-secondary btn-sm"
                          onClick={() => setEditing("mindmap")}
                        >
                          Edit mindmap
                        </button>
                      </div>
                    )}
                    <Suspense
                      fallback={
                        <div className="spinner-border spinner-border-sm" />
                      }
                    >
                      <MindmapView markdown={note.mindmap} title={note.title} />
                    </Suspense>
                  </>
                ) : (
                  <p className="text-muted mb-0">
                    {processing
                      ? "The mindmap is being drawn..."
                      : 'No mindmap yet. Click "Generate notes".'}
                  </p>
                ))}
              {activeTab === "transcript" &&
                (editing === "speakers" ? (
                  <SpeakerNamesForm
                    segments={note.transcript.segments}
                    speakerNames={note.speakerNames}
                    onSave={saveSpeakers}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <>
                    {speakerCount > 1 && !processing && (
                      <div className="text-end mb-2">
                        <button className="btn btn-outline-secondary btn-sm" onClick={() => setEditing("speakers")}>
                          Name the speakers
                        </button>
                      </div>
                    )}
                    <TranscriptView
                      transcript={note.transcript}
                      speakerNames={note.speakerNames}
                      onSeek={seek}
                      activeTime={playingTime}
                      focus={focus}
                    />
                  </>
                ))}
              {activeTab === "flashcards" && (
                <FlashcardsPanel noteId={id} canGenerate={hasNotes && note.status === "done"} />
              )}
              {activeTab === "ask" && (
                <>
                  {searchIndexMessage(note) && (
                    <p className="small text-muted">{searchIndexMessage(note)}</p>
                  )}
                  <AskPanel noteId={id} onSeek={seek} />
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <PrintableNote note={note} />
    </div>
  );
}

export default NotePageRoute;
