import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/authContext.js";

// One page for both forms: mode="login" or mode="register"
function AuthPage({ mode }) {
  const isRegister = mode === "register";
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = location.state?.from || "/";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (user) return <Navigate to={returnTo} replace />;

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      if (isRegister) await register(name.trim(), email.trim(), password);
      else await login(email.trim(), password);
      navigate(returnTo, { replace: true });
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  }

  return (
    <div className="row justify-content-center">
      <div className="col-sm-10 col-md-7 col-lg-5">
        <div className="card card-body">
          <h2 className="h4 mb-3">{isRegister ? "Create your account" : "Log in"}</h2>
          <form onSubmit={handleSubmit}>
            {isRegister && (
              <div className="mb-3">
                <label htmlFor="name" className="form-label">Name</label>
                <input
                  id="name"
                  className="form-control"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  required
                />
              </div>
            )}
            <div className="mb-3">
              <label htmlFor="email" className="form-label">Email</label>
              <input
                id="email"
                type="email"
                className="form-control"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </div>
            <div className="mb-3">
              <label htmlFor="password" className="form-label">Password</label>
              <input
                id="password"
                type="password"
                className="form-control"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={isRegister ? "new-password" : "current-password"}
                minLength={isRegister ? 8 : undefined}
                required
              />
              {isRegister && <div className="form-text">At least 8 characters.</div>}
            </div>
            {error && <div className="alert alert-danger">{error}</div>}
            <div className="d-grid">
              <button className="btn btn-primary" disabled={submitting}>
                {submitting ? "Please wait..." : isRegister ? "Create account" : "Log in"}
              </button>
            </div>
          </form>
          <p className="small text-muted mt-3 mb-0">
            {isRegister ? (
              <>Already have an account? <Link to="/login" state={location.state}>Log in</Link></>
            ) : (
              <>New here? <Link to="/register" state={location.state}>Create an account</Link></>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

export default AuthPage;
