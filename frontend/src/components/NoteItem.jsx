import { Link } from "react-router-dom";

const statusColors = {
  done: "bg-success",
  failed: "bg-danger",
};

function NoteItem({ note, onDelete }) {
  const statusClass = statusColors[note.status] || "bg-secondary";

  return (
    <div className="list-group-item">
      <div className="d-flex justify-content-between align-items-center">
        <h3 className="h6 mb-1">
          <Link to={`/notes/${note._id}`}>{note.title}</Link>
        </h3>
        <div>
          <span className={`badge ${statusClass} me-2`}>{note.status}</span>
          <button
            className="btn btn-sm btn-outline-danger"
            onClick={() => onDelete(note._id)}
          >
            Delete
          </button>
        </div>
      </div>
      <div className="small text-muted">
        <span className="badge text-bg-light border me-2">
          {note.sourceType}
        </span>
        {new Date(note.createdAt).toLocaleString()}
      </div>
    </div>
  );
}
export default NoteItem;
