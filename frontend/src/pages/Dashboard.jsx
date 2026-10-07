import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getNotes, deleteNote } from "../api/notes.api.js";
import { socket } from "../api/socket.js";
import NoteItem from "../components/NoteItem.jsx";
import NewNotePanel from "../components/NewNotePanel.jsx";

function Dashboard() {
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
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
      <h2 className="h4 mb-3">Your notes</h2>
      {notes.length === 0 ? (
        <p className="text-muted">No notes yet. Upload a recording to get started.</p>
      ) : (
        <div className="list-group">
          {notes.map((note) => (
            <NoteItem key={note._id} note={note} onDelete={handleDelete} />
          ))}
        </div>
      )}
    </div>
  );
}

export default Dashboard;
