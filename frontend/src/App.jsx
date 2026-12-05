import { Routes, Route, Link, useNavigate } from "react-router-dom";
import Dashboard from "./pages/Dashboard.jsx";
import NotePage from "./pages/NotePage.jsx";
import AuthPage from "./pages/AuthPage.jsx";
import AskPage from "./pages/AskPage.jsx";
import StudyPage from "./pages/StudyPage.jsx";
import SharedNotePage from "./pages/SharedNotePage.jsx";
import RequireAuth from "./auth/RequireAuth.jsx";
import { useAuth } from "./auth/authContext.js";

function App() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function createAccount() {
    logout();
    navigate("/register");
  }

  return (
    <div className="container py-4">
      <header className="d-flex justify-content-between align-items-center mb-4">
        <h1 className="mb-0">
          <Link to="/" className="text-decoration-none text-reset">
            SmartNotes
          </Link>
        </h1>
        {user && (
          <div className="d-flex align-items-center gap-2">
            <Link to="/ask" className="btn btn-outline-primary btn-sm">
              Ask your notes
            </Link>
            <Link to="/study" className="btn btn-outline-primary btn-sm">
              Study
            </Link>
            <span className="text-muted small">{user.name}</span>
            <button className="btn btn-outline-secondary btn-sm" onClick={logout}>
              Log out
            </button>
          </div>
        )}
      </header>
      {user?.demoExpiresAt && (
        <div className="alert alert-info small d-flex flex-wrap align-items-center gap-2 py-2">
          <span>
            You are using a demo account with sample notes. It and everything you add are deleted on{" "}
            {new Date(user.demoExpiresAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.
          </span>
          <button className="btn btn-sm btn-outline-primary" onClick={createAccount}>
            Create your own account
          </button>
        </div>
      )}
      <Routes>
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
        <Route path="/notes/:id" element={<RequireAuth><NotePage /></RequireAuth>} />
        <Route path="/ask" element={<RequireAuth><AskPage /></RequireAuth>} />
        <Route path="/study" element={<RequireAuth><StudyPage /></RequireAuth>} />
        {/* Public: anyone with a share link */}
        <Route path="/shared/:token" element={<SharedNotePage />} />
        <Route path="*" element={<p className="text-muted">Page not found.</p>} />
      </Routes>
    </div>
  );
}
export default App;
