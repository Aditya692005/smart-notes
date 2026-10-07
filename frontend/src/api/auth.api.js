import { request } from "./client.js";

export const registerUser = (data) => request("/api/auth/register", { method: "POST", body: data });
export const loginUser = (data) => request("/api/auth/login", { method: "POST", body: data });
export const fetchMe = () => request("/api/auth/me");
