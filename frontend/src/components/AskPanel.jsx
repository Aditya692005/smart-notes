import { useState } from "react";
import { Link } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { askNotes, searchPassages } from "../api/ask.api.js";
import { excerpt, highlightTerms, linkCitations } from "../utils/answers.js";

const MODES = [
  { id: "ask", label: "Ask a question", placeholder: "e.g. What did the lecturer say about normalisation?" },
  { id: "search", label: "Find exact words", placeholder: "e.g. third normal form" },
];

// "Ask your notes": a question answered from the user's recordings with numbered
// citations, or a plain word search through the transcripts.
// noteId (optional): only this note. onSeek(seconds) (optional, with noteId): sources'
// times jump within the page instead of opening the note.
function AskPanel({ noteId, onSeek }) {
  const [mode, setMode] = useState("ask");
  const [text, setText] = useState("");
  const [result, setResult] = useState(null); // { mode, query, answer?, answerable?, sources }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    const query = text.trim();
    if (!query) return;
    setLoading(true);
    setError("");
    try {
      if (mode === "ask") {
        const answer = await askNotes({ question: query, noteId });
        setResult({ mode, query, ...answer });
      } else {
        const { passages } = await searchPassages({ q: query, noteId });
        setResult({ mode, query, sources: passages });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function switchMode(id) {
    setMode(id);
    setResult(null);
    setError("");
  }

  const current = MODES.find((m) => m.id === mode);

  return (
    <div>
      <div className="btn-group btn-group-sm mb-2" role="group" aria-label="Ask or search">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`btn ${mode === m.id ? "btn-secondary" : "btn-outline-secondary"}`}
            onClick={() => switchMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="d-flex gap-2 mb-3">
        <input
          className="form-control"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={current.placeholder}
          maxLength={mode === "ask" ? 500 : 200}
          aria-label={current.label}
        />
        <button className="btn btn-primary text-nowrap" disabled={loading || text.trim().length < 2}>
          {loading ? "Working..." : mode === "ask" ? "Ask" : "Search"}
        </button>
      </form>

      {error && <div className="alert alert-danger">{error}</div>}
      {result &&
        (result.mode === "ask" ? (
          <Answer result={result} onSeek={onSeek} />
        ) : (
          <Passages result={result} onSeek={onSeek} />
        ))}
    </div>
  );
}

function Answer({ result, onSeek }) {
  const cited = result.sources.filter((s) => s.cited);
  const others = result.sources.filter((s) => !s.cited);
  return (
    <div>
      <div className={`card card-body mb-3 ${result.answerable ? "" : "text-muted"}`}>
        <ReactMarkdown>{linkCitations(result.answer, cited.map((s) => s.number))}</ReactMarkdown>
      </div>
      {cited.length > 0 && (
        <>
          <h3 className="h6">Sources</h3>
          <SourceList sources={cited} query={result.query} onSeek={onSeek} />
        </>
      )}
      {others.length > 0 && (
        <details className="mt-2">
          <summary className="small text-muted">Other passages that were searched ({others.length})</summary>
          <SourceList sources={others} query={result.query} onSeek={onSeek} />
        </details>
      )}
    </div>
  );
}

function Passages({ result, onSeek }) {
  if (!result.sources.length) return <p className="text-muted">No passages contain those words.</p>;
  return <SourceList sources={result.sources} query={result.query} onSeek={onSeek} />;
}

function SourceList({ sources, query, onSeek }) {
  return (
    <ol className="list-group mt-2">
      {sources.map((source) => (
        <li key={`${source.noteId}-${source.number}`} id={`source-${source.number}`} className="list-group-item">
          <div className="d-flex flex-wrap gap-2 align-items-baseline small mb-1">
            <span className="badge text-bg-light border">{source.number}</span>
            <Link to={`/notes/${source.noteId}`} className="fw-semibold">
              {source.noteTitle}
            </Link>
            {source.timeRange &&
              (onSeek ? (
                <button type="button" className="btn btn-link btn-sm p-0" onClick={() => onSeek(source.start)}>
                  {source.timeRange}
                </button>
              ) : (
                // Opens the note at that moment (the video starts there for YouTube notes)
                <Link to={`/notes/${source.noteId}?t=${Math.floor(source.start)}`}>{source.timeRange}</Link>
              ))}
            {source.url && (
              <a href={source.url} target="_blank" rel="noreferrer" className="text-muted">
                on YouTube
              </a>
            )}
            {source.kind === "summary" && <span className="text-muted">summary</span>}
          </div>
          <p className="small mb-0" style={{ whiteSpace: "pre-line" }}>
            {highlightTerms(excerpt(source.text, query), query).map((piece, i) =>
              piece.match ? <mark key={i}>{piece.text}</mark> : piece.text,
            )}
          </p>
        </li>
      ))}
    </ol>
  );
}

export default AskPanel;
