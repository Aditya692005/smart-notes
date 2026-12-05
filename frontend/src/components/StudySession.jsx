import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getDueFlashcards, reviewFlashcard } from "../api/flashcards.api.js";

const GRADE_BUTTONS = [
  { grade: "again", label: "Again", style: "btn-outline-danger" },
  { grade: "hard", label: "Hard", style: "btn-outline-warning" },
  { grade: "good", label: "Good", style: "btn-outline-success" },
  { grade: "easy", label: "Easy", style: "btn-outline-primary" },
];

// Studies the cards that are due: question, "Show answer", then grade how well you
// remembered. The server schedules the next review (SM-2); a forgotten card is due
// again 10 minutes later. noteId: only this note's cards.
function StudySession({ noteId, showNoteTitles = false, onDone }) {
  const [queue, setQueue] = useState(null); // due cards, null while loading
  const [nextDueAt, setNextDueAt] = useState(null);
  const [revealed, setRevealed] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [batch, setBatch] = useState(0); // a new value fetches the cards due again

  useEffect(() => {
    let current = true;
    getDueFlashcards({ noteId })
      .then((data) => {
        if (!current) return;
        setQueue(data.cards);
        setNextDueAt(data.nextDueAt);
      })
      .catch((err) => current && setError(err.message));
    return () => {
      current = false;
    };
  }, [noteId, batch]);

  const card = queue?.[0];

  async function grade(value) {
    setSaving(true);
    try {
      await reviewFlashcard(card._id, value);
    } catch (err) {
      // 409: already reviewed in another tab; just move on
      if (err.status !== 409) {
        setError(err.message);
        setSaving(false);
        return;
      }
    }
    setReviewed((n) => n + 1);
    setRevealed(false);
    setSaving(false);
    if (queue.length > 1) {
      setQueue(queue.slice(1));
    } else {
      // End of this batch: fetch again (more cards may be due, e.g. ones past the first 50)
      setQueue(null);
      setBatch((n) => n + 1);
    }
  }

  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!queue) return <div className="spinner-border spinner-border-sm" role="status" />;

  if (!card) {
    return (
      <div className="text-center py-4">
        <p className="mb-1">{reviewed ? `Done: ${reviewed} card${reviewed === 1 ? "" : "s"} reviewed.` : "Nothing to study right now."}</p>
        {nextDueAt && (
          <p className="small text-muted">
            Next card due {new Date(nextDueAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.
          </p>
        )}
        {onDone && (
          <button className="btn btn-outline-secondary btn-sm" onClick={onDone}>
            Close
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="card">
      <div className="card-header d-flex justify-content-between small text-muted">
        <span>
          {queue.length} due
          {showNoteTitles && card.note && (
            <>
              {" "}
              &middot; <Link to={`/notes/${card.note._id}`}>{card.note.title}</Link>
            </>
          )}
        </span>
        {onDone && (
          <button className="btn btn-link btn-sm p-0" onClick={onDone}>
            Stop
          </button>
        )}
      </div>
      <div className="card-body text-center">
        <p className="fs-5 mb-3" style={{ whiteSpace: "pre-line" }}>
          {card.front}
        </p>
        {revealed ? (
          <>
            <hr />
            <p className="mb-4" style={{ whiteSpace: "pre-line" }}>
              {card.back}
            </p>
            <p className="small text-muted mb-2">How well did you remember it?</p>
            <div className="d-flex flex-wrap justify-content-center gap-2">
              {GRADE_BUTTONS.map((button) => (
                <button
                  key={button.grade}
                  className={`btn ${button.style}`}
                  disabled={saving}
                  onClick={() => grade(button.grade)}
                >
                  {button.label}
                  <span className="d-block small opacity-75">{card.nextIntervals?.[button.grade]}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <button className="btn btn-primary" onClick={() => setRevealed(true)} autoFocus>
            Show answer
          </button>
        )}
      </div>
    </div>
  );
}

export default StudySession;
