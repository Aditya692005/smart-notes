import NotesView from "./NotesView.jsx";
import TranscriptView from "./TranscriptView.jsx";

// What gets printed (or saved as PDF): title, notes and transcript on plain pages.
// Hidden on screen; shown only when printing (Bootstrap's d-none d-print-block).
function PrintableNote({ note }) {
  return (
    <div className="d-none d-print-block">
      <h1 className="h3">{note.title}</h1>
      <p className="text-muted small">
        {note.sourceType} &middot; {new Date(note.createdAt).toLocaleString()}
      </p>
      {note.notes && <NotesView notes={note.notes} />}
      {note.transcript?.text && (
        <section className="mt-4" style={{ breakBefore: "page" }}>
          <h3 className="h5">Transcript</h3>
          <TranscriptView transcript={note.transcript} speakerNames={note.speakerNames} />
        </section>
      )}
    </div>
  );
}

export default PrintableNote;
