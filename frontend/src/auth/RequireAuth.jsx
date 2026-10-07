import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "./authContext.js";

// Wraps pages that need a logged-in user; everyone else is sent to /login
function RequireAuth({ children }) {
  const { user, checking } = useAuth();
  const location = useLocation();

  if (checking) {
    return (
      <div className="text-center py-5">
        <div className="spinner-border" role="status">
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }
  if (!user) {
    // remember where they wanted to go, to return there after logging in
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return children;
}

export default RequireAuth;
