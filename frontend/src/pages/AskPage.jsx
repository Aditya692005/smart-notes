import { Link } from "react-router-dom";
import AskPanel from "../components/AskPanel.jsx";

function AskPage() {
  return (
    <div>
      <Link to="/" className="d-inline-block mb-3">
        Back to notes
      </Link>
      <h2 className="h4">Ask your notes</h2>
      <p className="text-muted small">
        Answers come only from your own recordings, with numbered sources you can check. New
        recordings become searchable a moment after their notes are ready.
      </p>
      <AskPanel />
    </div>
  );
}

export default AskPage;
