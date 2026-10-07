import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { ApiError } from "./ApiError.js";

// A signed token that proves "this request comes from user <id>"
export function signToken(userId) {
  return jwt.sign({ sub: String(userId) }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });
}

// Returns the user id inside a valid token, or throws a 401
export function verifyToken(token) {
  try {
    return jwt.verify(token, env.jwtSecret).sub;
  } catch (err) {
    throw new ApiError(
      401,
      err.name === "TokenExpiredError"
        ? "Your session has expired, please log in again"
        : "Invalid login, please log in again",
    );
  }
}
