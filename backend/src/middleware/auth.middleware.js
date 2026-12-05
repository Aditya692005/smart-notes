import { User } from "../models/User.js";
import { ApiError } from "../utils/ApiError.js";
import { verifyToken } from "../utils/token.js";

// Only lets requests through that carry a valid "Authorization: Bearer <token>" header.
// Sets req.userId for the controllers.
export async function requireAuth(req, res, next) {
  const [scheme, token] = (req.headers.authorization || "").split(" ");
  if (scheme !== "Bearer" || !token) throw new ApiError(401, "Please log in");

  const userId = verifyToken(token);
  // (a demo account that ran out counts as gone, even before it is deleted)
  if (!(await User.isActive(userId))) {
    throw new ApiError(401, "This account no longer exists");
  }

  req.userId = userId;
  next();
}
