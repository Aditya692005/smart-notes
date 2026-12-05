import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getNotes, deleteNote } from "../api/notes.api.js";
import { getDueFlashcards } from "../api/flashcards.api.js";
import { socket } from "../api/socket.js";
import NoteItem from "../components/NoteItem.jsx";
import NewNotePanel from "../components/NewNotePanel.jsx";
import { applyNoteUpdate } from "../utils/noteUpdates.js";

const SOURCE_FILTERS = [
  { id: "all", label: "All sources" },
  { id: "upload", label: "Uploads" },
  { id: "youtube", label: "YouTube" },
  { id: "live", label: "Live recordings" },
];

const SEARCH_DELAY_MS = 300; // wait for a pause in typing before asking the server

// Same rule the server uses, so a note arriving live only appears if it fits the filters
function matchesFilters(note, query, source) {
  const sourceOk =
    source === "all" ||
    (source === "upload" ? ["audio", "video"].includes(note.sourceType) : note.sourceType === source);
  return sourceOk && (!query || note.title?.toLowerCase().includes(query.toLowerCase()));
}

function Dashboard() {
  const [notes, setNotes] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState(""); // `search` once typing pauses
  const [sourceFilter, setSourceFilter] = useState("all");
  const [reloadKey, setReloadKey] = useState(0);
  // Which list the notes on screen belong to; while it differs from the current one, we're loading
  const [loadedKey, setLoadedKey] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [cardsDue, setCardsDue] = useState(0);
  const navigate = useNavigate();

  // "N flashcards due" reminder (just the count)
  useEffect(() => {
    let current = true;
    getDueFlashcards({ limit: 1 })
      .then((data) => current && setCardsDue(data.due))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);

  const listKey = `${query}|${sourceFilter}|${reloadKey}`;
  const loading = loadedKey !== listKey;
  const filtering = query !== "" || sourceFilter !== "all";

  // Debounce: search only after the user stops typing for a moment
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  // First page, whenever the search or filter changes
  useEffect(() => {
    let current = true; // ignore the answer if the user changed the search meanwhile
    getNotes({ q: query, source: sourceFilter })
      .then((page) => {
        if (!current) return;
        setNotes(page.notes);
        setNextCursor(page.nextCursor);
        setError("");
      })
      .catch((err) => current && setError(err.message))
      .finally(() => current && setLoadedKey(listKey));
    return () => {
      current = false;
    };
  }, [query, sourceFilter, listKey]);

  // Live updates: change the matching note in the list (or add a new one at the top)
  useEffect(() => {
    function handleUpdate(update) {
      setNotes((prev) => applyNoteUpdate(prev, update, (note) => matchesFilters(note, query, sourceFilter)));
    }
    // After the connection drops and comes back, reload in case we missed updates
    function handleReconnect() {
      setReloadKey((key) => key + 1);
    }

    socket.on("note:update", handleUpdate);
    socket.io.on("reconnect", handleReconnect);
    return () => {
      socket.off("note:update", handleUpdate);
      socket.io.off("reconnect", handleReconnect);
    };
  }, [query, sourceFilter]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const page = await getNotes({ q: query, source: sourceFilter, cursor: nextCursor });
      // A note may already be on screen if it arrived live; don't show it twice
      setNotes((prev) => [...prev, ...page.notes.filter((note) => !prev.some((p) => p._id === note._id))]);
      setNextCursor(page.nextCursor);
    } catch (err) {
      window.alert(err.message);
    } finally {
      setLoadingMore(false);
    }
  }

  // Upload / link accepted: open the new note to watch it being processed
  function handleCreated(note) {
    navigate(`/notes/${note._id}`);
  }

  async function handleDelete(id) {
    if (!window.confirm("Delete this note?")) return;
    try {
      await deleteNote(id);
      setNotes((prev) => prev.filter((note) => note._id !== id));
    } catch (err) {
      window.alert(err.message);
    }
  }

  if (loadedKey === null) {
    return (
      <div className="text-center py-5">
        <div className="spinner-border" role="status">
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }

  return (
    <div>
      {cardsDue > 0 && (
        <div className="alert alert-info d-flex justify-content-between align-items-center py-2">
          <span>
            {cardsDue} flashcard{cardsDue === 1 ? " is" : "s are"} due for review.
          </span>
          <Link to="/study" className="btn btn-primary btn-sm">
            Study now
          </Link>
        </div>
      )}
      <NewNotePanel onCreated={handleCreated} />
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h2 className="h4 mb-0">
          Your notes
          {loading && <span className="spinner-border spinner-border-sm ms-2 text-secondary" role="status" />}
        </h2>
        {(notes.length > 0 || filtering || search) && (
          <div className="d-flex gap-2">
            <input
              type="search"
              className="form-control form-control-sm"
              placeholder="Search titles..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search notes"
            />
            <select
              className="form-select form-select-sm w-auto"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter by source"
            >
              {SOURCE_FILTERS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      {notes.length === 0 ? (
        !loading && (
          <p className="text-muted">
            {filtering ? "No notes match your search." : "No notes yet. Upload a recording to get started."}
          </p>
        )
      ) : (
        <>
          <div className="list-group">
            {notes.map((note) => (
              <NoteItem key={note._id} note={note} onDelete={handleDelete} />
            ))}
          </div>
          {nextCursor && (
            <div className="text-center mt-3">
              <button className="btn btn-outline-secondary btn-sm" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Loading..." : "Load more"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default Dashboard;
