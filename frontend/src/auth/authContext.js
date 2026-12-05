import { createContext, useContext } from "react";

// Shared login state: { user, checking, login, register, tryDemo, logout }
export const AuthContext = createContext(null);

export function useAuth() {
  return useContext(AuthContext);
}
