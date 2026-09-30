const statusColors = {
  done: "bg-success",
  failed: "bg-danger",
};

function NoteItem({ note }) {
  const statusClass = statusColors[note.status] || "bg-secondary";

  return (
    <div className="list-group-item">
      <div className="d-flex justify-content-between align-items-center">
        <h3 className="h6 mb-1">{note.title}</h3>
        <span className={`badge ${statusClass}`}>{note.status}</span>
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
