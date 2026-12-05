import { Link } from "react-router-dom";
import StudySession from "../components/StudySession.jsx";

// Every due flashcard from every note, in one session
function StudyPage() {
  return (
    <div>
      <Link to="/" className="d-inline-block mb-3">
        Back to notes
      </Link>
      <h2 className="h4">Study</h2>
      <p className="text-muted small">
        Cards you remember well come back after longer and longer gaps; cards you forget come back
        soon (spaced repetition). A few minutes a day is enough.
      </p>
      <StudySession showNoteTitles />
    </div>
  );
}

export default StudyPage;
