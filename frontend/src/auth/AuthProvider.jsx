import { useEffect, useMemo, useState } from "react";
import { AuthContext } from "./authContext.js";
import { fetchMe, loginUser, registerUser, startDemo } from "../api/auth.api.js";
import { getToken, setToken, clearToken } from "../api/token.js";
import { socket } from "../api/socket.js";

// Knows who is logged in and shares it with the whole app through AuthContext
function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // With a saved token we first ask the server who we are; without one there's nothing to check
  const [checking, setChecking] = useState(() => Boolean(getToken()));

  // On page load: turn a saved token back into a logged-in user
  useEffect(() => {
    if (!getToken()) return;
    fetchMe()
      .then(({ user }) => setUser(user))
      .catch((err) => {
        if (err.status === 401) clearToken(); // expired or invalid
      })
      .finally(() => setChecking(false));
  }, []);

  // The live connection follows the login state
  useEffect(() => {
    if (user) socket.connect();
    else socket.disconnect();
  }, [user]);

  // The server rejected our token (on a request or the live connection): log out
  useEffect(() => {
    function handleExpired() {
      setUser(null);
    }
    function handleConnectError(err) {
      if (err.message === "Unauthorized") {
        clearToken();
        setUser(null);
      }
    }
    window.addEventListener("auth:expired", handleExpired);
    socket.on("connect_error", handleConnectError);
    return () => {
      window.removeEventListener("auth:expired", handleExpired);
      socket.off("connect_error", handleConnectError);
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      checking,
      async login(email, password) {
        const { token, user } = await loginUser({ email, password });
        setToken(token);
        setUser(user);
      },
      async register(name, email, password) {
        const { token, user } = await registerUser({ name, email, password });
        setToken(token);
        setUser(user);
      },
      async tryDemo() {
        const { token, user } = await startDemo();
        setToken(token);
        setUser(user);
      },
      logout() {
        clearToken();
        setUser(null);
      },
    }),
    [user, checking],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthProvider;
