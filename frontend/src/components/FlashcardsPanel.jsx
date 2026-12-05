import { useEffect, useState } from "react";
import {
  createFlashcard,
  deleteFlashcard,
  generateFlashcards,
  getNoteFlashcards,
  updateFlashcard,
} from "../api/flashcards.api.js";
import StudySession from "./StudySession.jsx";

// A note's flashcards: make them with the AI or by hand, edit, delete, and study.
function FlashcardsPanel({ noteId, canGenerate }) {
  const [cards, setCards] = useState(null);
  const [due, setDue] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [studying, setStudying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // card id, or "new"

  useEffect(() => {
    let current = true;
    getNoteFlashcards(noteId)
      .then((data) => {
        if (!current) return;
        setCards(data.cards);
        setDue(data.due);
      })
      .catch((err) => current && setError(err.message));
    return () => {
      current = false;
    };
  }, [noteId, reloadKey]);

  const reload = () => setReloadKey((n) => n + 1);

  // Runs a change, then reloads the list; returns whether it worked
  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
      reload();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (studying) {
    return (
      <StudySession
        noteId={noteId}
        onDone={() => {
          setStudying(false);
          reload();
        }}
      />
    );
  }
  if (!cards) return error ? <div className="alert alert-danger">{error}</div> : <div className="spinner-border spinner-border-sm" />;

  return (
    <div>
      <div className="d-flex flex-wrap gap-2 mb-3">
        <button className="btn btn-primary btn-sm" disabled={!due} onClick={() => setStudying(true)}>
          Study {due ? `(${due} due)` : ""}
        </button>
        {canGenerate && (
          <button className="btn btn-outline-primary btn-sm" disabled={busy} onClick={() => run(() => generateFlashcards(noteId))}>
            {busy ? "Working..." : cards.length ? "Make more with AI" : "Make flashcards with AI"}
          </button>
        )}
        <button className="btn btn-outline-secondary btn-sm" onClick={() => setEditing("new")}>
          Add a card
        </button>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}

      {editing === "new" && (
        <CardForm
          onSave={(card) => run(() => createFlashcard(noteId, card)).then((ok) => ok && setEditing(null))}
          onCancel={() => setEditing(null)}
        />
      )}

      {cards.length === 0 && editing !== "new" && (
        <p className="text-muted mb-0">No flashcards yet.</p>
      )}
      <ul className="list-group">
        {cards.map((card) =>
          editing === card._id ? (
            <li key={card._id} className="list-group-item">
              <CardForm
                card={card}
                onSave={(changes) => run(() => updateFlashcard(card._id, changes)).then((ok) => ok && setEditing(null))}
                onCancel={() => setEditing(null)}
              />
            </li>
          ) : (
            <li key={card._id} className="list-group-item">
              <div className="d-flex justify-content-between gap-2">
                <div>
                  <p className="fw-semibold mb-1">{card.front}</p>
                  <p className="mb-1 small" style={{ whiteSpace: "pre-line" }}>{card.back}</p>
                  <p className="mb-0 small text-muted">{describeSchedule(card.review)}</p>
                </div>
                <div className="d-flex flex-column gap-1">
                  <button className="btn btn-link btn-sm p-0" onClick={() => setEditing(card._id)}>
                    Edit
                  </button>
                  <button
                    className="btn btn-link btn-sm p-0 text-danger"
                    onClick={() => window.confirm("Delete this card?") && run(() => deleteFlashcard(card._id))}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

function describeSchedule(review) {
  if (!review?.count) return "New";
  const due = new Date(review.dueAt);
  return due <= new Date()
    ? `Due now (reviewed ${review.count} time${review.count === 1 ? "" : "s"})`
    : `Next review ${due.toLocaleDateString([], { dateStyle: "medium" })}`;
}

function CardForm({ card, onSave, onCancel }) {
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  return (
    <form
      className="card card-body mb-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ front, back });
      }}
    >
      <label className="form-label small mb-1">Question</label>
      <input className="form-control mb-2" value={front} maxLength={500} onChange={(e) => setFront(e.target.value)} required />
      <label className="form-label small mb-1">Answer</label>
      <textarea className="form-control mb-2" rows={3} value={back} maxLength={2000} onChange={(e) => setBack(e.target.value)} required />
      <div className="d-flex gap-2">
        <button className="btn btn-primary btn-sm">Save</button>
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default FlashcardsPanel;
