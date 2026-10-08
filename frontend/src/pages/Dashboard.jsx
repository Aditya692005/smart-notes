import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getNotes, deleteNote } from "../api/notes.api.js";
import { socket } from "../api/socket.js";
import NoteItem from "../components/NoteItem.jsx";
import NewNotePanel from "../components/NewNotePanel.jsx";

const SOURCE_FILTERS = [
  { id: "all", label: "All sources" },
  { id: "upload", label: "Uploads" },
  { id: "youtube", label: "YouTube" },
  { id: "live", label: "Live recordings" },
];

function Dashboard() {
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const navigate = useNavigate();

  useEffect(() => {
    async function load() {
      try {
        const data = await getNotes();
        setNotes(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [reloadKey]);

  // Live updates: change the matching note in the list (or add a new one at the top)
  useEffect(() => {
    function handleUpdate(update) {
      setNotes((prev) =>
        prev.some((note) => note._id === update._id)
          ? prev.map((note) => (note._id === update._id ? { ...note, ...update } : note))
          : [update, ...prev],
      );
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
  }, []);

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

  const query = search.trim().toLowerCase();
  const visibleNotes = notes.filter(
    (note) =>
      (!query || note.title.toLowerCase().includes(query)) &&
      (sourceFilter === "all" ||
        (sourceFilter === "upload" ? ["audio", "video"].includes(note.sourceType) : note.sourceType === sourceFilter)),
  );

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
    return <div className="alert alert-danger">{error}</div>;
  }

  return (
    <div>
      <NewNotePanel onCreated={handleCreated} />
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h2 className="h4 mb-0">Your notes</h2>
        {notes.length > 0 && (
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
      {notes.length === 0 ? (
        <p className="text-muted">No notes yet. Upload a recording to get started.</p>
      ) : visibleNotes.length === 0 ? (
        <p className="text-muted">No notes match your search.</p>
      ) : (
        <div className="list-group">
          {visibleNotes.map((note) => (
            <NoteItem key={note._id} note={note} onDelete={handleDelete} />
          ))}
        </div>
      )}
    </div>
  );
}

export default Dashboard;
