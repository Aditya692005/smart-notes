import { Routes, Route, Link } from "react-router-dom";
import Dashboard from "./pages/Dashboard.jsx";
import NotePage from "./pages/NotePage.jsx";

function App() {
  return (
    <div className="container py-4">
      <h1 className="mb-4">
        <Link to="/" className="text-decoration-none text-reset">
          SmartNotes
        </Link>
      </h1>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/notes/:id" element={<NotePage />} />
        <Route
          path="*"
          element={<p className="text-muted">Page not found.</p>}
        />
      </Routes>
    </div>
  );
}
export default App;
