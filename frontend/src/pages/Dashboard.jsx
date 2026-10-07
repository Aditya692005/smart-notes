import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getNotes, deleteNote } from "../api/notes.api.js";
import NoteItem from "../components/NoteItem.jsx";
import UploadForm from "../components/UploadForm.jsx";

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

  // Successful upload: open the new note to read its transcript
  function handleUploaded(note) {
    navigate(`/notes/${note._id}`);
  }

  // Failed upload: the backend saved a "failed" note, so refresh the list to show it
  function handleUploadFailed() {
    setReloadKey((key) => key + 1);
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
      <UploadForm onUploaded={handleUploaded} onFailed={handleUploadFailed} />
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
